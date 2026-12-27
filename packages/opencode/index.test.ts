import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"

// Playback tests run the real plugin with stand-in processes and a throwaway home (so the settings are a
// test file): both must be in place before index.ts loads, hence the import below them.
const home = mkdtempSync(join(tmpdir(), "agent-aloud-home-"))
// Bun's homedir() ignores a changed HOME, so replace it.
const os = await import("node:os")
mock.module("node:os", () => ({ ...os, homedir: () => home }))
const configPath = join(home, ".config/agent-aloud/settings.json")

class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  killed = false
  kill() {
    if (!this.killed) queueMicrotask(() => this.emit("exit"))
    this.killed = true
    return true
  }
}
// Paragraphs handed to Piper with the voice each was read in, and the pw-play processes, newest last.
const spoken: string[] = []
const voices: string[] = []
// Piper's --length-scale for each paragraph: its speed preset (SPEEDS).
const scales: number[] = []
const players: FakeChild[] = []
mock.module("node:child_process", () => ({
  spawn: (command: string, args: string[] = []) => {
    const child = new FakeChild()
    if (command === "pw-play") players.push(child)
    else if (command !== "ffmpeg") {
      const end = child.stdin.end.bind(child.stdin)
      const model = args[args.indexOf("--model") + 1] ?? ""
      const scale = Number(args[args.indexOf("--length-scale") + 1])
      child.stdin.end = ((chunk?: unknown) => {
        if (chunk) {
          spoken.push(String(chunk))
          voices.push(model.split("/").pop()!.replace(/\.onnx$/, ""))
          scales.push(scale)
        }
        return end()
      }) as typeof child.stdin.end
    }
    return child
  },
}))

const { installedVoices, PROJECT_FILE, readProject, secondaryOf, SPEEDS } = await import("agent-aloud-core/settings")
const { announcement, firstParagraph, questionReading, wholeReply } = await import("agent-aloud-core/text")
const { createPlayer } = await import("agent-aloud-core/player")

// Never the real client: it would start a daemon for this user. Its options are what the plugin wires up.
let options: any
mock.module("agent-aloud-core/client", () => ({ createClient: (given: unknown) => ((options = given), speaker) }))
// The daemon's player, in this process: the socket between them has its own tests (packages/core).
const { Speak } = await import("./rpc.ts")
const player = createPlayer((state) => options?.onState(state))
const userStops: boolean[] = []
const speaker = {
  ...player,
  get state() {
    return player.state
  },
  start() {},
  stop(dropHeld: boolean) {
    userStops.push(dropHeld)
    player.stop()
  },
}
const { default: plugin, kindOf, partKind, questionText } = await import("./index.ts")
const shared = (globalThis as any).__agentAloud

// Stand-in voices in the default voices folder: a model and its .json each; `half` has no .json.
const voicesDir = join(home, ".local/share/piper/voices")
mkdirSync(voicesDir, { recursive: true })
for (const name of ["en_US-amy-medium", "en_GB-second-low", "en_GB-third-low"]) {
  writeFileSync(join(voicesDir, `${name}.onnx`), "")
  writeFileSync(join(voicesDir, `${name}.onnx.json`), "{}")
}
writeFileSync(join(voicesDir, "half.onnx"), "")
const SECOND = "en_GB-second-low"
// How long a message waits for its kind (READ-030), shortened from 3 s.
const HOLD = 100
shared.holdMs = HOLD

const dirs: string[] = [home]
const project = (contents?: string) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-aloud-test-"))
  dirs.push(dir)
  if (contents !== undefined) writeFileSync(join(dir, PROJECT_FILE), contents)
  return dir
}
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

// READ-003
describe("text clean-up", () => {
  const reply = [
    "## Result",
    "",
    "The **build** passed, see [the log](https://example.com/log) or https://example.com/raw for `bun test`.",
    "",
    "```sh",
    "bun test",
    "```",
    "",
    "| a | b |",
    "|---|---|",
    "",
    "- first item",
    "- second _item_",
    "",
    "---",
  ].join("\n")

  test("first paragraph skips headings, keeps link text, reads bare URLs as a link", () => {
    expect(firstParagraph(reply)).toBe("The build passed, see the log or a link for bun test.")
  })

  test("whole reply drops code, tables and rules; one paragraph per line; headings and items end as sentences", () => {
    expect(wholeReply(reply).split("\n")).toEqual([
      "Result.",
      "The build passed, see the log or a link for bun test.",
      "first item. second item",
    ])
  })

  test("nothing readable gives no paragraph", () => {
    expect(firstParagraph("```\ncode only\n```")).toBeUndefined()
    expect(wholeReply("| a | b |")).toBe("")
  })
})

// READ-025
describe("question text", () => {
  // The form OpenCode 2.5.1's question tool creates: one field per question.
  // `about` is every answer's description; left out, answers have none.
  const form = (...questions: { question: string; labels: string[]; about?: string }[]) => ({
    id: "frm_1",
    sessionID: "ses_1",
    title: "Questions",
    metadata: { kind: "question" },
    fields: questions.map((q, i) => ({
      key: `q${i}`,
      title: "Header",
      description: q.question,
      type: "string",
      options: q.labels.map((label) => ({ value: label, label, ...(q.about ? { description: q.about } : {}) })),
      custom: true,
    })),
  })

  test("reads the question, then the recommended answer without its mark", () => {
    const text = questionText(
      form({ question: "When should messages be read?", labels: ["Live, as each appears (Recommended)", "All at the end"] }),
    )
    expect(text).toBe("When should messages be read?\nRecommended: Live, as each appears.")
  })

  test("finds the mark on any answer, not only the first", () => {
    expect(questionText(form({ question: "Which?", labels: ["A", "B (recommended)"] }))).toBe("Which?\nRecommended: B.")
  })

  test("no recommendation reads the question alone", () => {
    expect(questionText(form({ question: "Which one?", labels: ["A", "B"] }))).toBe("Which one?")
  })

  test("the recommended answer's description follows its label", () => {
    const text = questionText(
      form({ question: "When?", labels: ["Live (Recommended)", "Later"], about: "Each message is read as it's written" }),
    )
    expect(text).toBe("When?\nRecommended: Live. Each message is read as it's written.")
  })

  test("several recommended answers: one paragraph each, only the first says Recommended", () => {
    const answers = [
      { label: "A (Recommended)", description: "About A." },
      { label: "B", description: "About B." },
      { label: "C (Recommended)", description: "About C." },
      { label: "D (Recommended)" },
    ]
    expect(questionReading("Which?", answers)).toBe("Which?\nRecommended: A. About A.\nC. About C.\nD.")
  })

  test("a label's own end punctuation isn't doubled", () => {
    expect(questionReading("Go?", [{ label: "Yes, go! (Recommended)", description: "Now!" }])).toBe(
      "Go?\nRecommended: Yes, go. Now!",
    )
  })

  test("only the first question of several", () => {
    const text = questionText(
      form({ question: "First?", labels: ["Yes (Recommended)"] }, { question: "Second?", labels: ["No (Recommended)"] }),
    )
    expect(text).toBe("First?\nRecommended: Yes.")
  })

  test("Markdown in the question and the label is cleaned up", () => {
    const text = questionText(form({ question: "Use **`bun test`** here?", labels: ["`bun` (Recommended)"] }))
    expect(text).toBe("Use bun test here?\nRecommended: bun.")
  })

  test("other forms read nothing; a question with no readable text falls back to its header", () => {
    expect(questionText({ ...form({ question: "Token?", labels: [] }), metadata: { kind: "mcp" } })).toBeUndefined()
    expect(questionText(form({ question: "", labels: ["A (Recommended)"] }))).toBe("Header\nRecommended: A.")
    expect(questionText(form({ question: "```\ncode\n```", labels: [] }))).toBe("Header")
    expect(questionText({ metadata: { kind: "question" }, fields: [] })).toBeUndefined()
  })
})

// READ-017
describe("question announcement", () => {
  test("names the session, without doubling its end punctuation", () => {
    expect(announcement("Fix the build.")).toBe("Fix the build has a question.")
  })

  test("untitled sessions", () => {
    expect(announcement(undefined)).toBe("A session has a question.")
    expect(announcement("  ")).toBe("A session has a question.")
  })
})

// READ-016 to READ-019, READ-024 through the plugin, with stand-in Piper and pw-play processes.
describe("question playback", () => {
  const root = mkdtempSync(join(tmpdir(), "agent-aloud-project-"))
  dirs.push(root)
  const writeSettings = (extra: object = {}) => {
    mkdirSync(join(home, ".config/agent-aloud"), { recursive: true })
    writeFileSync(configPath, JSON.stringify({ projects: [root], interrupt: "never", ...extra }))
  }
  const sessions = new Map<string, object>([
    ["ses_view", { id: "ses_view", projectID: "prj_1", title: "Viewed work" }],
    ["ses_back", { id: "ses_back", projectID: "prj_1", title: "Background work" }],
    ["ses_sub", { id: "ses_sub", projectID: "prj_1", parentID: "ses_view", title: "Subagent" }],
    ["ses_other", { id: "ses_other", projectID: "prj_2", title: "Other project" }],
  ])
  const states: { speaking: boolean; sessionID?: string; key?: string }[] = []
  const sent: string[] = []
  let rpc: any
  let command: any
  let dispose: () => void

  // The event stream: every subscribed instance gets every event, in order, as in OpenCode.
  const streams: { pending: object[]; wake?: () => void }[] = []
  const subscribe = () => {
    const queue: { pending: object[]; wake?: () => void } = { pending: [] }
    streams.push(queue)
    return {
      async *[Symbol.asyncIterator]() {
        while (true) {
          while (queue.pending.length) yield queue.pending.shift()
          await new Promise<void>((resolve) => (queue.wake = resolve))
        }
      },
    }
  }
  let eventID = 0
  const push = async (type: string, data: object) => {
    const event = { id: `evt_${++eventID}`, type, data }
    for (const queue of streams) {
      queue.pending.push(event)
      queue.wake?.()
    }
    await Bun.sleep(10)
  }
  // The session's messages as `session.context` returns them.
  let context: object[] = []
  // Delay on the main instance's session lookups, so another instance can run ahead of it.
  let lookup = 0
  const ask = (formID: string, sessionID: string) =>
    push("form.created", {
      form: {
        id: formID,
        sessionID,
        title: "Questions",
        metadata: { kind: "question" },
        fields: [{ key: "q0", title: "Mode", description: "Which mode?", type: "string", options: [{ value: "Fast (Recommended)", label: "Fast (Recommended)" }] }],
      },
    })
  // The current paragraph finishes playing.
  const finish = async () => {
    players.at(-1)?.emit("exit")
    await Bun.sleep(10)
  }

  beforeAll(async () => {
    writeSettings()
    dispose = await plugin.setup({
      location: { directory: root, project: { id: "prj_1", canonical: root, directory: root } },
      session: {
        get: async ({ sessionID }: { sessionID: string }) => {
          if (lookup) await Bun.sleep(lookup)
          return { data: sessions.get(sessionID) }
        },
        context: async () => ({ data: context }),
      },
      command: { transform: async (edit: any) => edit({ add: (spec: unknown) => (command = spec) }) },
      rpc: {
        register: async (_contract: unknown, handlers: unknown) => {
          rpc = handlers
          const emit = async (name: string, data: any) => {
            sent.push(name)
            if (name === "changed") states.push(data)
          }
          return { events: { emit }, dispose: async () => {} }
        },
      },
      event: { subscribe },
    })
    await rpc.openSessions({ window: "w1", ids: ["ses_view"] })
  })
  afterEach(async () => {
    await rpc.stop()
    writeSettings()
    await rpc.openSessions({ window: "w1", ids: ["ses_view"] })
    await rpc.openSessions({ window: "w2", ids: [], closed: true })
    context = []
    lookup = 0
    spoken.length = 0
    voices.length = 0
    scales.length = 0
    states.length = 0
    sent.length = 0
    rmSync(join(root, PROJECT_FILE), { force: true })
  })
  afterAll(() => dispose())

  test("the viewed session's question is read with its recommendation", async () => {
    await ask("frm_a", "ses_view")
    expect(spoken).toEqual(["Which mode?"])
    await finish()
    expect(spoken).toEqual(["Which mode?", "Recommended: Fast."])
  })

  test("answering a question being read moves on to what waits after it", async () => {
    await ask("frm_b", "ses_view")
    await ask("frm_c", "ses_back")
    await push("form.replied", { id: "frm_b", sessionID: "ses_view", answer: {} })
    expect(spoken).toEqual(["Which mode?", "Background work has a question."])
  })

  test("answering a question still waiting drops it", async () => {
    await rpc.say({ text: "A long reading", key: "part:1" })
    expect(states.at(-1)).toEqual({ speaking: true, key: "part:1" })
    await ask("frm_d", "ses_view")
    await push("form.cancelled", { id: "frm_d", sessionID: "ses_view" })
    await finish()
    expect(spoken).toEqual(["A long reading"])
    expect(states.at(-1)).toEqual({ speaking: false })
  })

  test("a subagent's question is announced with its top-level session's title", async () => {
    await ask("frm_e", "ses_sub")
    expect(spoken).toEqual(["Viewed work has a question."])
  })

  // READ-044
  test("with no window open, only the session prompted last is read", async () => {
    const write = (sessionID: string, text: string) =>
      push("session.text.ended", { sessionID, assistantMessageID: `msg_${text}`, ordinal: 0, text })
    const prompt = (sessionID: string) => push("session.execution.started", { sessionID })
    // Prompted with the app open: it must not speak once the app is closed.
    await prompt("ses_back")
    await rpc.openSessions({ window: "w1", ids: [], closed: true })
    await write("ses_back", "Behind the app.")
    expect(spoken).toEqual([])
    await prompt("ses_view")
    // A subagent's turn is no prompt of the user's.
    await prompt("ses_sub")
    await write("ses_view", "One.")
    await write("ses_back", "Two.")
    expect(spoken).toEqual(["One."])
    await rpc.stop()
    await prompt("ses_back")
    await write("ses_view", "Three.")
    await write("ses_back", "Four.")
    expect(spoken).toEqual(["One.", "Four."])
    await rpc.stop()
    // A window without a session is open all the same.
    await rpc.openSessions({ window: "w1", ids: [] })
    await write("ses_back", "Five.")
    expect(spoken).toEqual(["One.", "Four."])
  })

  // READ-020 to READ-023, READ-005, READ-017
  test("a fresh install starts with the default settings", async () => {
    rmSync(configPath)
    expect(await rpc.mode()).toEqual({ mode: "all" })
    expect(await rpc.interrupt()).toEqual({ interrupt: "model" })
    expect(await rpc.finishParagraph()).toEqual({ finishParagraph: false })
    expect((await rpc.speed()).speed).toBe(1.4)
    expect(await rpc.openOnly()).toEqual({ openOnly: true })
    expect(await rpc.announceQuestions()).toEqual({ announceQuestions: true })
  })

  // CTL-013
  test("/speak reset restores the defaults but keeps opt-ins and Piper paths", async () => {
    writeFileSync(
      configPath,
      JSON.stringify({
        projects: [root],
        piper: "/opt/piper",
        speed: 3,
        mode: "first",
        openOnly: false,
        secondaryVoice: SECOND,
        secondarySpeed: 2,
      }),
    )
    await command.execute({ sessionID: "ses_view", prompt: { text: "reset" } })
    expect(JSON.parse(readFileSync(configPath, "utf8"))).toEqual({
      voice: "en_US-amy-medium",
      piper: "/opt/piper",
      voicesDir: join(home, ".local/share/piper/voices"),
      speed: 1.4,
      mode: "all",
      interrupt: "model",
      finishParagraph: false,
      openOnly: true,
      claudeCode: { replyButton: true, answerButton: true },
      announceQuestions: true,
      streaming: true,
      projects: [root],
    })
    expect(sent).toContain("reset")
    expect(spoken).toEqual(["Settings are back to their defaults."])
  })

  test("/speak reset says when the project file still overrides a setting", async () => {
    writeFileSync(join(root, PROJECT_FILE), `{ "enabled": true, "speed": 2 }`)
    await command.execute({ sessionID: "ses_view", prompt: { text: "reset" } })
    expect(spoken).toEqual(["Settings are back to their defaults. This project's speak file still overrides some of them."])
  })

  // SET-017
  test("a settings file that can't be read is left alone, and saving says so", async () => {
    writeFileSync(join(root, PROJECT_FILE), `{ "enabled": true }`)
    for (const text of ["speed 2", "mode full", "on", "off", "reset"]) {
      writeFileSync(configPath, `{ "projects": [`)
      await command.execute({ sessionID: "ses_view", prompt: { text } })
      expect(spoken.at(-1)).toBe("The settings file can't be read, so nothing was saved.")
      expect(readFileSync(configPath, "utf8")).toBe(`{ "projects": [`)
    }
    const changes = {
      setSpeed: { speed: 2 },
      setMode: { mode: "full" },
      setInterrupt: { interrupt: "never" },
      setFinishParagraph: { finishParagraph: true },
      setOpenOnly: { openOnly: false },
      setAnnounceQuestions: { announceQuestions: false },
      setStreaming: { streaming: false },
      setVoice: { voice: SECOND },
      setSecondaryVoice: { secondaryVoice: SECOND },
      setSecondarySpeed: { secondarySpeed: 2 },
    }
    expect(Object.keys(changes).sort()).toEqual(Object.keys(rpc).filter((name) => name.startsWith("set")).sort())
    for (const [name, input] of Object.entries(changes)) {
      spoken.length = 0
      expect(await rpc[name](input)).toEqual({})
      expect(spoken).toEqual(["The settings file can't be read, so nothing was saved."])
      expect(readFileSync(configPath, "utf8")).toBe(`{ "projects": [`)
    }
  })

  // READ-036
  test("the user's stop is everywhere; a prompt's stop is not", async () => {
    writeSettings({ interrupt: "user" })
    userStops.length = 0
    await push("session.execution.started", { sessionID: "ses_view" })
    await command.execute({ sessionID: "ses_view", prompt: { text: "stop" } })
    await rpc.stop()
    expect(userStops).toEqual([false, true, true])
  })

  // READ-034
  test("an in-process player from before the daemon is silenced on the first load", async () => {
    const killed: string[] = []
    const old: any = { queue: ["x"], current: {}, player: [{ kill: () => killed.push("player") }] }
    ;(globalThis as any).__speakPlugin = old
    const loaded = await plugin.setup({
      location: { directory: "/elsewhere" },
      command: { transform: async () => {} },
      rpc: { register: async () => ({ events: { emit: async () => {} }, dispose: async () => {} }) },
      event: { subscribe: () => ({ async *[Symbol.asyncIterator]() {} }) },
    })
    loaded()
    expect(killed).toEqual(["player"])
    // An old instance for another location still lives, and starts a reading.
    old.player = [{ kill: () => killed.push("later") }]
    expect(killed).toEqual(["player", "later"])
    delete (globalThis as any).__speakPlugin
  })

  // READ-019
  test("a reload leaves the reading playing", async () => {
    await rpc.say({ text: "Still going" })
    const player = players.at(-1)!
    const quiet = { async *[Symbol.asyncIterator]() {} }
    const reloaded = await plugin.setup({
      location: { directory: root, project: { id: "prj_1", canonical: root, directory: root } },
      session: { get: async () => ({}), context: async () => ({ data: [] }) },
      command: { transform: async () => {} },
      rpc: { register: async () => ({ events: { emit: async () => {} }, dispose: async () => {} }) },
      event: { subscribe: () => quiet },
    })
    reloaded()
    await Bun.sleep(10)
    expect(player.killed).toBe(false)
    expect(spoken).toEqual(["Still going"])
  })

  const later = (input: object) =>
    rpc.question({
      question: "Which colour?",
      answers: [{ label: "Red (Recommended)", description: "Warm" }, { label: "Blue" }],
      sessionID: "ses_view",
      ...input,
    })

  test("a question you move to cuts off what plays and is read with its recommendation", async () => {
    await rpc.say({ text: "Something long" })
    await later({ key: "question:Which colour?" })
    expect(players.at(-2)!.killed).toBe(true)
    expect(spoken).toEqual(["Something long", "Which colour?"])
    expect(states.at(-1)).toEqual({ speaking: true, sessionID: "ses_view", key: "question:Which colour?" })
  })

  test("answering the set stops a question you moved to", async () => {
    await ask("frm_h", "ses_view")
    await later({})
    await push("form.replied", { id: "frm_h", sessionID: "ses_view", answer: {} })
    await Bun.sleep(10)
    expect(spoken).toEqual(["Which mode?", "Which colour?"])
    expect(states.at(-1)).toEqual({ speaking: false })
  })

  test("moving to a question reads nothing where reading is off; the question speaker still reads", async () => {
    writeSettings({ projects: [] })
    await later({})
    expect(spoken).toEqual([])
    await later({ asked: true })
    expect(spoken).toEqual(["Which colour?"])
  })

  test("nothing for other projects, or with announcements off", async () => {
    await ask("frm_f", "ses_other")
    writeSettings({ announceQuestions: false })
    await ask("frm_g", "ses_back")
    expect(spoken).toEqual([])
  })

  // READ-026 to READ-030: one step (assistant message) of the viewed session at a time.
  describe("secondary voice for updates", () => {
    let step = 0
    let message = ""
    const event = (type: string, data: object = {}) =>
      push(`session.${type}`, { sessionID: "ses_view", assistantMessageID: message, ...data })
    const write = async (text: string, ordinal = 0) => {
      await event("text.started", { ordinal })
      await event("text.ended", { ordinal, text })
    }
    const tool = (name: string) => event("tool.input.started", { id: `call_${eventID}`, name })
    beforeEach(() => {
      message = `msg_${++step}`
      writeSettings({ secondaryVoice: SECOND })
    })

    test("a message followed by a tool waits, then reads in the secondary voice", async () => {
      await write("Checking the build.")
      expect(spoken).toEqual([])
      await tool("shell")
      expect(spoken).toEqual(["Checking the build."])
      expect(voices).toEqual([SECOND])
    })

    test("a message followed by a question, or ending the turn, reads in the primary voice", async () => {
      await write("One thing first.")
      await tool("question")
      message = `msg_${++step}`
      await write("All done.")
      await event("step.ended", { finish: "stop" })
      await finish()
      expect(spoken).toEqual(["One thing first.", "All done."])
      expect(voices).toEqual(["en_US-amy-medium", "en_US-amy-medium"])
    })

    test("text after the step's tools, with the agent going on, is an update", async () => {
      await tool("read")
      await write("Read it, next the edit.", 1)
      await event("step.ended", { finish: "tool-calls" })
      expect(voices).toEqual([SECOND])
    })

    test("a message whose end arrives after its tool has started reads at once", async () => {
      await event("text.started", { ordinal: 0 })
      await tool("edit")
      await event("text.ended", { ordinal: 0, text: "Editing." })
      expect(voices).toEqual([SECOND])
    })

    test("a failed step or an interrupted turn reads what waits in the primary voice", async () => {
      await write("Trying again.")
      await event("step.failed", { error: {} })
      message = `msg_${++step}`
      await write("Stopping here.")
      await push("session.execution.interrupted", { sessionID: "ses_view", reason: "user" })
      await finish()
      expect(spoken).toEqual(["Trying again.", "Stopping here."])
      expect(voices).toEqual(["en_US-amy-medium", "en_US-amy-medium"])
    })

    test("with nothing after it for the wait limit, a message reads in the primary voice", async () => {
      await write("Thinking.")
      await Bun.sleep(HOLD - 40)
      expect(spoken).toEqual([])
      await Bun.sleep(80)
      expect(voices).toEqual(["en_US-amy-medium"])
    })

    test("the question decides whichever tool follows it, and a tool before it makes an update", async () => {
      await write("Before asking.")
      await tool("question")
      await tool("shell")
      message = `msg_${++step}`
      await write("Working first.")
      await tool("shell")
      await tool("question")
      await finish()
      expect(spoken).toEqual(["Before asking.", "Working first."])
      expect(voices).toEqual(["en_US-amy-medium", SECOND])
    })

    test("Stop drops what waits", async () => {
      await write("Never heard.")
      await rpc.stop()
      await tool("shell")
      await Bun.sleep(HOLD + 20)
      expect(spoken).toEqual([])
    })

    // READ-035
    test("when the desktop app quits, what waits is dropped and its windows count as closed", async () => {
      await write("Held.")
      options.onClosed()
      await tool("shell")
      message = `msg_${++step}`
      await write("Written after.")
      await tool("shell")
      expect(spoken).toEqual([])
    })

    // READ-036
    test("the user's Stop in another tool drops what waits here", async () => {
      await write("Held.")
      options.onStopped()
      await tool("shell")
      await Bun.sleep(HOLD + 20)
      expect(spoken).toEqual([])
    })

    test("a step another instance already finished still classifies a message held late", async () => {
      const other = await plugin.setup({
        location: { directory: "/elsewhere", project: { id: "prj_2", canonical: "/elsewhere", directory: "/elsewhere" } },
        session: { get: async () => ({}), context: async () => ({ data: [] }) },
        command: { transform: async () => {} },
        rpc: { register: async () => ({ events: { emit: async () => {} }, dispose: async () => {} }) },
        event: { subscribe },
      })
      lookup = 40
      await event("text.started", { ordinal: 0 })
      await tool("question")
      await event("text.ended", { ordinal: 0, text: "Asking now." })
      await event("step.ended", { finish: "tool-calls" })
      await Bun.sleep(60)
      other()
      streams.splice(1)
      expect(voices).toEqual(["en_US-amy-medium"])
    })

    test("switching sessions while a message waits still reads it", async () => {
      await write("Halfway.")
      await rpc.openSessions({ window: "w1", ids: ["ses_back"] })
      await tool("shell")
      expect(voices).toEqual([SECOND])
    })

    test("a prompt that stops reading drops what waits; one that doesn't keeps it", async () => {
      writeSettings({ secondaryVoice: SECOND, interrupt: "both" })
      await write("Dropped.")
      await push("session.execution.started", { sessionID: "ses_view" })
      await tool("shell")
      expect(spoken).toEqual([])
      message = `msg_${++step}`
      writeSettings({ secondaryVoice: SECOND, interrupt: "model" })
      await write("Kept.")
      await push("session.execution.started", { sessionID: "ses_view" })
      await tool("shell")
      expect(spoken).toEqual(["Kept."])
    })

    test("every instance sees the events, the message reads once", async () => {
      const other = await plugin.setup({
        location: { directory: "/elsewhere", project: { id: "prj_2", canonical: "/elsewhere", directory: "/elsewhere" } },
        session: { get: async () => ({}), context: async () => ({ data: [] }) },
        command: { transform: async () => {} },
        rpc: { register: async () => ({ events: { emit: async () => {} }, dispose: async () => {} }) },
        event: { subscribe },
      })
      await write("Once.")
      await tool("shell")
      await finish()
      other()
      streams.splice(1)
      expect(spoken).toEqual(["Once."])
    })

    test("without a secondary voice, messages read at once in the primary voice", async () => {
      writeSettings()
      await write("Right away.")
      expect(voices).toEqual(["en_US-amy-medium"])
    })

    // READ-042
    describe("while it is written", () => {
      const all = { mode: "all" }
      const delta = (text: string) => event("text.delta", { ordinal: 0, delta: text })
      const second = async () => ({
        off: await plugin.setup({
          location: { directory: root, project: { id: "prj_1", canonical: root, directory: root } },
          session: { get: async ({ sessionID }: any) => ({ data: sessions.get(sessionID) }), context: async () => ({ data: [] }) },
          command: { transform: async () => {} },
          rpc: { register: async () => ({ events: { emit: async () => {} }, dispose: async () => {} }) },
          event: { subscribe },
        }),
      })

      test("reads from the second paragraph on, each paragraph once, in the primary voice", async () => {
        writeSettings({ ...all, secondaryVoice: SECOND })
        await event("text.started", { ordinal: 0 })
        await delta("One.\n")
        await delta("\n")
        expect(spoken).toEqual([])
        await delta("Tw")
        expect(spoken).toEqual(["One."])
        await finish()
        await delta("o.\n\nThree")
        await event("text.ended", { ordinal: 0, text: "One.\n\nTwo.\n\nThree." })
        await event("step.ended", { finish: "stop" })
        await finish()
        await finish()
        await finish()
        expect(spoken).toEqual(["One.", "Two.", "Three."])
        expect(voices).toEqual(Array(3).fill("en_US-amy-medium"))
        expect(player.busy).toBe(false)
      })

      test("an update goes on in the secondary voice from the paragraph after it is known", async () => {
        writeSettings({ ...all, secondaryVoice: SECOND })
        for (const [next, second] of [
          [() => tool("shell"), SECOND],
          [() => event("step.ended", { finish: "tool-calls" }), SECOND],
          [() => tool("question"), "en_US-amy-medium"],
        ] as const) {
          voices.length = 0
          message = `msg_${++step}`
          await event("text.started", { ordinal: 0 })
          await delta("One.\n\nTwo")
          await event("text.ended", { ordinal: 0, text: "One.\n\nTwo." })
          await next()
          await finish()
          await finish()
          expect(voices).toEqual(["en_US-amy-medium", second])
          expect(player.busy).toBe(false)
        }
      })

      test("one paragraph waits for its kind; with the setting off, so does everything", async () => {
        writeSettings({ ...all, secondaryVoice: SECOND, streaming: false })
        await event("text.started", { ordinal: 0 })
        await delta("One.\n\nTwo")
        expect(spoken).toEqual([])
        writeSettings({ ...all, secondaryVoice: SECOND })
        message = `msg_${++step}`
        await event("text.started", { ordinal: 0 })
        await delta("Looking.")
        await event("text.ended", { ordinal: 0, text: "Looking." })
        await tool("shell")
        expect(spoken).toEqual(["Looking."])
        expect(voices).toEqual([SECOND])
      })

      test("Stop in mid-message silences the rest of it", async () => {
        writeSettings(all)
        await event("text.started", { ordinal: 0 })
        await delta("One.\n\nTwo")
        await rpc.stop()
        await delta(".\n\nThree")
        await event("text.ended", { ordinal: 0, text: "One.\n\nTwo.\n\nThree." })
        await event("step.ended", { finish: "stop" })
        expect(spoken).toEqual(["One."])
        expect(player.busy).toBe(false)
      })

      test("a turn that breaks off ends its message, and another session's end doesn't", async () => {
        writeSettings(all)
        await event("text.started", { ordinal: 0 })
        await delta("One.\n\nTwo")
        await finish()
        await push("session.execution.interrupted", { sessionID: "ses_back", reason: "user" })
        expect(player.busy).toBe(true)
        await delta(".\n\nThree")
        expect(spoken).toEqual(["One.", "Two."])
        await finish()
        await push("session.execution.interrupted", { sessionID: "ses_view", reason: "user" })
        expect(player.busy).toBe(false)
      })

      test("two instances of the project read it once, though one is slow", async () => {
        writeSettings(all)
        const { off } = await second()
        lookup = 30
        await event("text.started", { ordinal: 0 })
        await delta("One.\n\nTwo")
        await event("text.ended", { ordinal: 0, text: "One.\n\nTwo." })
        await Bun.sleep(80)
        await finish()
        await finish()
        off()
        streams.splice(1)
        expect(spoken).toEqual(["One.", "Two."])
        expect(player.busy).toBe(false)
      })

      test("a mode picked in mid-message doesn't read it again at the end of the turn", async () => {
        writeSettings(all)
        await event("text.started", { ordinal: 0 })
        await delta("One.\n\nTwo")
        writeSettings({ mode: "full" })
        await event("text.ended", { ordinal: 0, text: "One.\n\nTwo." })
        context = [{ type: "assistant", content: [{ type: "text", text: "One.\n\nTwo." }] }]
        await push("session.execution.succeeded", { sessionID: "ses_view" })
        for (let i = 0; i < 4; i++) await finish()
        expect(spoken).toEqual(["One.", "Two."])
      })

      // READ-019
      test("another version's client is closed and replaced, this one's is kept", async () => {
        let closes = 0
        const old = { ...speaker, close: () => closes++ }
        shared.speaker = old
        shared.speakerVersion = 6
        const { off } = await second()
        expect(closes).toBe(1)
        expect(shared.speaker).not.toBe(old)
        const now = shared.speaker
        const { off: offAgain } = await second()
        expect(shared.speaker).toBe(now)
        off()
        offAgain()
        streams.splice(1)
      })

      test("the switch is saved", async () => {
        expect(await rpc.streaming()).toEqual({ streaming: true })
        await rpc.setStreaming({ streaming: false })
        expect(await rpc.streaming()).toEqual({ streaming: false })
      })
    })

    // READ-031, SET-013
    test("updates read at the secondary speed, or the primary speed when none is picked", async () => {
      const scale = (speed: number) => SPEEDS.get(speed)!.lengthScale
      writeSettings({ secondaryVoice: SECOND, speed: 1.4, secondarySpeed: 2 })
      expect(await rpc.secondarySpeed()).toEqual({ secondarySpeed: 2 })
      await write("Fast update.")
      await tool("shell")
      await finish()
      message = `msg_${++step}`
      await write("Final.")
      await event("step.ended", { finish: "stop" })
      await finish()
      await rpc.setSecondarySpeed({ secondarySpeed: 0 })
      expect(await rpc.secondarySpeed()).toEqual({ secondarySpeed: 0 })
      message = `msg_${++step}`
      await write("Same speed.")
      await tool("shell")
      expect(voices).toEqual([SECOND, "en_US-amy-medium", SECOND])
      expect(scales).toEqual([scale(2), scale(1.4), scale(1.4)])
    })

    // READ-027, SET-010
    test("a missing primary voice falls back to Amy; only installed voices are saved", async () => {
      writeSettings({ voice: "no-such-voice", secondaryVoice: SECOND })
      expect(await rpc.voice()).toEqual({ voice: "en_US-amy-medium" })
      expect(await rpc.secondaryVoice()).toEqual({ secondaryVoice: SECOND })
      await rpc.setVoice({ voice: "half" })
      await rpc.setSecondaryVoice({ secondaryVoice: "half" })
      expect(JSON.parse(readFileSync(configPath, "utf8"))).toMatchObject({ voice: "no-such-voice", secondaryVoice: SECOND })
      await rpc.setSecondaryVoice({ secondaryVoice: "" })
      expect(await rpc.secondaryVoice()).toEqual({ secondaryVoice: "" })
      await write("Fallback.")
      await event("step.ended", { finish: "stop" })
      expect(voices).toEqual(["en_US-amy-medium"])
    })

    // READ-028
    test("a speaker under an update reads in the secondary voice; without a part, the primary", async () => {
      context = [
        { type: "user", id: "msg_u", content: [{ type: "text", text: "go" }] },
        {
          type: "assistant",
          id: "msg_a",
          finish: "tool-calls",
          content: [{ type: "reasoning", text: "" }, { type: "text", text: "Pushing." }, { type: "tool", id: "c1", name: "shell" }],
        },
      ]
      await rpc.say({ text: "Pushing.", sessionID: "ses_view", partID: "msg_a:text:0" })
      await rpc.say({ text: "Pushing.", sessionID: "ses_view" })
      expect(voices).toEqual([SECOND, "en_US-amy-medium"])
    })
  })
})

// READ-026, READ-028
describe("update or final", () => {
  test("the next action decides", () => {
    expect(kindOf({ tool: "shell" })).toBe("update")
    expect(kindOf({ tool: "question" })).toBe("final")
    expect(kindOf({ finish: "stop" })).toBe("final")
    expect(kindOf({ finish: "tool-calls" })).toBe("update")
    expect(kindOf({ finish: "length" })).toBe("final")
    expect(kindOf({})).toBe("final")
  })

  const messages = [
    { type: "user", id: "msg_u", content: [{ type: "text", text: "go" }] },
    {
      type: "assistant",
      id: "msg_a",
      finish: "tool-calls",
      content: [
        { type: "reasoning", text: "" },
        { type: "text", text: "Before the question." },
        { type: "tool", id: "c1", name: "question" },
        { type: "tool", id: "c2", name: "shell" },
        { type: "text", text: "After the tools." },
      ],
    },
    { type: "assistant", id: "msg_b", finish: "stop", content: [{ type: "text", text: "Done." }] },
  ]

  test("reply parts by the app's part IDs", () => {
    expect(partKind(messages, "msg_a:text:0")).toBe("final")
    expect(partKind(messages, "msg_a:text:1")).toBe("update")
    expect(partKind(messages, "msg_b:text:0")).toBe("final")
  })

  test("user, reasoning, missing and unknown parts are final", () => {
    expect(partKind(messages, "msg_u:text:0")).toBe("final")
    expect(partKind(messages, "msg_a:reasoning:0")).toBe("final")
    expect(partKind(messages, "msg_a:text:5")).toBe("final")
    expect(partKind(messages, "msg_gone:text:0")).toBe("final")
    expect(partKind(messages, "c2")).toBe("final")
  })
})

// READ-027, SET-010, SET-012
describe("voices", () => {
  test("lists installed voices only: a model with its .json", () => {
    expect(installedVoices()).toEqual(["en_GB-second-low", "en_GB-third-low", "en_US-amy-medium"])
  })

  test("the secondary voice: the project file wins, \"\" or the primary's own voice mean none", () => {
    expect(secondaryOf("en_US-amy-medium", undefined, SECOND)).toBe(SECOND)
    expect(secondaryOf("en_US-amy-medium", "en_GB-third-low", SECOND)).toBe("en_GB-third-low")
    expect(secondaryOf("en_US-amy-medium", "", SECOND)).toBeUndefined()
    expect(secondaryOf(SECOND, undefined, SECOND)).toBeUndefined()
    expect(secondaryOf("en_US-amy-medium", undefined, "half")).toBeUndefined()
    expect(secondaryOf("en_US-amy-medium", undefined, undefined)).toBeUndefined()
  })
})

// SET-002, SET-004
describe("project file", () => {
  test("reads JSONC with comments and trailing commas", () => {
    const dir = project(`// settings
{
  "enabled": false, // off here
  "mode": "full",
  "interrupt": "never",
  "finishParagraph": false,
  "speed": 1.4,
  "selectionButton": false,
  "replyButton": true,
  "answerButton": false,
}
`)
    expect(readProject(dir)).toEqual({
      enabled: false,
      mode: "full",
      interrupt: "never",
      finishParagraph: false,
      speed: 1.4,
      selectionButton: false,
      replyButton: true,
      answerButton: false,
    })
  })

  test("ignores invalid values key by key, and voices that aren't installed", () => {
    const dir = project(
      `{ "enabled": "yes", "mode": "loud", "speed": 1.33, "voice": "no-such-voice", "secondaryVoice": "half", "replyButton": false }`,
    )
    expect(readProject(dir)).toEqual({ replyButton: false })
  })

  // SET-012
  test("secondaryVoice: an installed voice, or \"\" for same as primary", () => {
    expect(readProject(project(`{ "voice": "en_GB-third-low", "secondaryVoice": "en_GB-second-low" }`))).toEqual({
      voice: "en_GB-third-low",
      secondaryVoice: "en_GB-second-low",
    })
    expect(readProject(project(`{ "secondaryVoice": "" }`))).toEqual({ secondaryVoice: "" })
  })

  // SET-014
  test("secondarySpeed: a speed preset only", () => {
    expect(readProject(project(`{ "secondarySpeed": 1.75 }`))).toEqual({ secondarySpeed: 1.75 })
    expect(readProject(project(`{ "secondarySpeed": 1.33 }`))).toEqual({})
  })

  test("ignores a file that doesn't parse", () => {
    expect(readProject(project(`{ "speed": 2, "mode": `))).toEqual({})
  })

  test("a missing file means no overrides", () => {
    expect(readProject(project())).toEqual({})
  })

  // The RPC rejects keys its schema doesn't list, and the desktop would then lose every override.
  test("every key the file can hold is in the project RPC's schema", () => {
    const all = readProject(
      project(`{ "enabled": true, "mode": "all", "interrupt": "both", "finishParagraph": true, "speed": 2,
        "voice": "en_GB-third-low", "secondaryVoice": "", "secondarySpeed": 2, "selectionButton": true, "replyButton": true, "answerButton": true }`),
    )
    expect(Object.keys(all).sort()).toEqual(Object.keys(Speak.methods.project.output.properties).sort())
  })
})

// READ-011
describe("speed presets", () => {
  test("offers exactly the presets", () => {
    expect([...SPEEDS.keys()]).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3, 4])
  })

  test("Piper gets faster up to 2x; above it, ffmpeg tempo makes up the rest", () => {
    const entries = [...SPEEDS.entries()]
    for (let i = 1; i < entries.length; i++)
      expect(entries[i]![1].lengthScale).toBeLessThanOrEqual(entries[i - 1]![1].lengthScale)
    for (const [speed, { tempo }] of entries) {
      if (speed <= 2) expect(tempo).toBeUndefined()
      else expect(tempo).toBeCloseTo(speed / 2, 5)
    }
  })
})
