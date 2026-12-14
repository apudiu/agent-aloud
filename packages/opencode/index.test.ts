import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"

// Playback tests run the real plugin with stand-in processes and a throwaway home (so speak.json is a
// test file): both must be in place before index.ts loads, hence the import below them.
const home = mkdtempSync(join(tmpdir(), "agent-aloud-home-"))
// Bun's homedir() ignores a changed HOME, so replace it.
const os = await import("node:os")
mock.module("node:os", () => ({ ...os, homedir: () => home }))
const configPath = join(home, ".config/opencode/speak.json")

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
// Paragraphs handed to Piper, and the pw-play processes, newest last.
const spoken: string[] = []
const players: FakeChild[] = []
mock.module("node:child_process", () => ({
  spawn: (command: string) => {
    const child = new FakeChild()
    if (command === "pw-play") players.push(child)
    else if (command !== "ffmpeg") {
      const end = child.stdin.end.bind(child.stdin)
      child.stdin.end = ((chunk?: unknown) => {
        if (chunk) spoken.push(String(chunk))
        return end()
      }) as typeof child.stdin.end
    }
    return child
  },
}))

const {
  announcement,
  default: plugin,
  firstParagraph,
  PROJECT_FILE,
  questionReading,
  questionText,
  readProject,
  SPEEDS,
  wholeReply,
} =
  await import("./index.ts")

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
    mkdirSync(join(home, ".config/opencode"), { recursive: true })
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

  // The plugin's event stream: events pushed here are handled in order.
  const pending: object[] = []
  let wake: (() => void) | undefined
  const stream = {
    async *[Symbol.asyncIterator]() {
      while (true) {
        while (pending.length) yield pending.shift()
        await new Promise<void>((resolve) => (wake = resolve))
      }
    },
  }
  let eventID = 0
  const push = async (type: string, data: object) => {
    pending.push({ id: `evt_${++eventID}`, type, data })
    wake?.()
    await Bun.sleep(10)
  }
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
        get: async ({ sessionID }: { sessionID: string }) => ({ data: sessions.get(sessionID) }),
        context: async () => ({ data: [] }),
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
      event: { subscribe: () => stream },
    })
    await rpc.openSessions({ window: "w1", ids: ["ses_view"] })
  })
  afterEach(async () => {
    await rpc.stop()
    writeSettings()
    spoken.length = 0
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
    writeFileSync(configPath, JSON.stringify({ projects: [root], piper: "/opt/piper", speed: 3, mode: "first", openOnly: false }))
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
      announceQuestions: true,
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
    const dir = project(`{ "enabled": "yes", "mode": "loud", "speed": 1.33, "voice": "no-such-voice", "replyButton": false }`)
    expect(readProject(dir)).toEqual({ replyButton: false })
  })

  test("ignores a file that doesn't parse", () => {
    expect(readProject(project(`{ "speed": 2, "mode": `))).toEqual({})
  })

  test("a missing file means no overrides", () => {
    expect(readProject(project())).toEqual({})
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
