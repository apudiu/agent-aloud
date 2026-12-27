import { afterAll, beforeEach, expect, mock, spyOn, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Player, Reading } from "./player.ts"

// A throwaway home, in place before settings.ts loads: Bun's homedir() ignores a changed HOME.
const home = mkdtempSync("/tmp/agent-aloud-session-")
const os = await import("node:os")
mock.module("node:os", () => ({ ...os, homedir: () => home }))
const { createSessions, parseReport } = await import("./session.ts")
const { settingsView, speakers } = await import("./commands.ts")
const { readConfig, settingsPath } = await import("./settings.ts")
if (!settingsPath().startsWith(home)) throw new Error("the settings must live in the throwaway home")
type Event = import("./session.ts").SessionEvent
afterAll(() => rmSync(home, { recursive: true, force: true }))

const voices = join(home, "voices")
mkdirSync(voices)
for (const voice of ["one", "two"]) for (const end of ["", ".json"]) writeFileSync(join(voices, `${voice}.onnx${end}`), "{}")
mkdirSync(join(home, ".config/agent-aloud"), { recursive: true })
const settings = (extra: object = {}) =>
  writeFileSync(
    join(home, ".config/agent-aloud/settings.json"),
    JSON.stringify({ voice: "one", secondaryVoice: "two", voicesDir: voices, projects: ["/p", "/q"], ...extra }),
  )

// What reached the player, as "how voice text".
let heard: string[]
let readings: Reading[]
// Whether the player still reads the messages it began.
let reads = true
function setup(holdMs = 60) {
  const note = (how: string) => (reading: Reading) => {
    readings.push(reading)
    heard.push(`${how} ${reading.sound.voice} ${reading.text}`)
  }
  const player = {
    say: note("say"),
    enqueue: note("enqueue"),
    cutIn: note("cutIn"),
    stop: () => void heard.push("stop"),
    reads: () => reads,
    dropClient: (gone: (id: string) => boolean) => heard.push(...["a", "other"].map((id) => `gone ${id} ${gone(id)}`)),
    closeQuestion: (id: string) => void heard.push(`close ${id}`),
  } as unknown as Player
  const sessions = createSessions(player, (client) => {
    heard.push(`everywhere ${client}`)
    sessions.dropHeld()
  }, holdMs)
  const send = (client: string, event: Event, project = "/p") =>
    sessions.handle({ client, session: { id: `session-${client}`, project, root: join(home, "none"), title: "My task" }, event })
  return { sessions, send }
}
const text = (value: string): Event => ({ type: "text", id: `id-${value}`, text: value })
const question = (extra: object = {}): Event => ({
  type: "question", id: "q", question: "Which one?", answers: [{ label: "Red (Recommended)" }], subagent: false, ...extra,
})
beforeEach(() => {
  heard = []
  readings = []
  reads = true
  settings()
})

test("a message before a tool is an update; before a question or the turn's end it is final (READ-026)", async () => {
  const { send } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", text("Looking."))
  expect(heard).toEqual([])
  await send("a", { type: "tool", asks: false })
  await send("a", text("Asking."))
  await send("a", { type: "tool", asks: true })
  await send("a", text("Done."))
  await send("a", { type: "turn-end", ok: true, answer: "Done." })
  expect(heard).toEqual(["cutIn two Looking.", "cutIn one Asking.", "cutIn one Done."])
  expect(readings[0]).toMatchObject({ key: "id-Looking.", sessionID: "session-a", client: "a" })
})

test("a message whose kind stays unknown is read in the primary voice, once and in order (READ-030)", async () => {
  const { send, sessions } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", text("One."))
  await send("a", text("Two."))
  expect(sessions.busy).toBe(true)
  await Bun.sleep(120)
  await send("a", { type: "tool", asks: false })
  expect(heard).toEqual(["cutIn one One.", "cutIn one Two."])
  expect(sessions.busy).toBe(false)
})

test("without a secondary voice nothing waits; `never` puts messages in line", async () => {
  settings({ secondaryVoice: undefined, interrupt: "never" })
  const { send } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", text("One."))
  expect(heard).toEqual(["enqueue one One."])
})

test("the final reply only, in the modes first and full; nothing for a failed turn", async () => {
  const { send } = setup()
  await send("a", { type: "active", at: 1 })
  const end = (ok: boolean): Event => ({ type: "turn-end", ok, id: "x", answer: "# Title\n\nFirst.\n\nSecond." })
  settings({ mode: "first" })
  await send("a", text("Looking."))
  await send("a", end(true))
  settings({ mode: "full" })
  await send("a", end(true))
  await send("a", end(false))
  expect(heard).toEqual(["cutIn one First.", "cutIn one Title.\nFirst.\nSecond."])
  expect(readings[0]!.key).toBe("x")
})

test("only the tab used last is read, also with two tabs in one project (READ-037)", async () => {
  settings({ secondaryVoice: undefined })
  const { send, sessions } = setup()
  // None used yet.
  await send("a", text("Nothing."))
  await send("a", { type: "active", at: 10 })
  await send("b", { type: "active", at: 20 })
  await send("a", text("Old tab."))
  await send("b", text("Same project."))
  await send("c", text("Other project."), "/q")
  // An older time, sent again by a tab that reconnects.
  await send("a", { type: "active", at: 10 })
  await send("a", text("Still old."))
  expect(heard).toEqual(["cutIn one Same project."])
  sessions.dropClient("b")
  await send("a", { type: "active", at: 10 })
  await send("a", text("Not by itself."))
  expect(heard.length).toBe(1)
  await send("a", { type: "active", at: 30 })
  await send("a", text("Used again."))
  expect(heard[1]).toBe("cutIn one Used again.")
  settings({ secondaryVoice: undefined, openOnly: false })
  await send("c", text("Every tab."), "/q")
  expect(heard[2]).toBe("cutIn one Every tab.")
})

test("a project that isn't opted in is silent, except for what the user asks for", async () => {
  const { send } = setup()
  await send("a", { type: "active", at: 1 }, "/no")
  for (const event of [text("Hi."), question(), { type: "prompt" }, { type: "turn-end", ok: true, answer: "Hi." }] as Event[])
    await send("a", event, "/no")
  expect(heard).toEqual([])
  await send("a", { type: "read", id: "x", text: "An *update*.", update: true }, "/no")
  await send("a", { type: "read", id: "y", text: "Final.", update: false }, "/no")
  expect(heard).toEqual(["say two An update.", "say one Final."])
})

test("questions: read in the tab used last, announced elsewhere and for subagents (READ-017, READ-018, READ-025)", async () => {
  const { send } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", question())
  await send("b", question())
  await send("a", question({ subagent: true }))
  await send("a", { type: "question-closed", id: "q" })
  settings({ announceQuestions: false })
  await send("b", question())
  expect(heard).toEqual([
    "cutIn one Which one?\nRecommended: Red.",
    "enqueue one My task has a question.",
    "enqueue one My task has a question.",
    "close q",
  ])
  expect(readings[0]).toMatchObject({ questionID: "q", key: "question:q" })
})

test("a prompt stops reading only where chosen, and drops its own session's messages (READ-021)", async () => {
  const { send } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", { type: "prompt" })
  expect(heard).toEqual([])
  settings({ interrupt: "user" })
  await send("a", text("Held."))
  await send("a", { type: "prompt" })
  // From a tab that isn't read.
  await send("b", { type: "prompt" })
  await Bun.sleep(100)
  expect(heard).toEqual(["stop"])
})

test("Stop and a closed session drop messages that wait (READ-036, READ-038)", async () => {
  const { send, sessions } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", text("Held."))
  await send("a", { type: "speak", args: "stop", lastReply: "" })
  await send("a", text("Held again."))
  sessions.dropClient("a")
  await Bun.sleep(100)
  expect(heard).toEqual(["everywhere a"])
})

test("`/speak again` reads the last reply; confirmations are spoken", async () => {
  const { send } = setup()
  await send("a", { type: "speak", args: "again", lastReply: "**All** done." })
  await send("a", { type: "speak", args: " AGAIN ", lastReply: "" })
  await send("a", { type: "speak", args: "", lastReply: "" })
  await send("a", { type: "speak", args: "off", lastReply: "" })
  await send("a", { type: "speak", args: "", lastReply: "" })
  expect(heard).toEqual([
    "say one All done.",
    "say one There is no reply to read yet.",
    "say one Speech is on for this project.",
    "say one Speech is off for this project.",
    "say one Speech is off for this project.",
  ])
})

test("clearing the conversation ends that session's reading only (READ-039)", async () => {
  const { send } = setup()
  await send("a", { type: "active", at: 1 })
  await send("a", text("Held."))
  await send("a", { type: "left" })
  await Bun.sleep(100)
  expect(heard).toEqual(["gone a true", "gone other false"])
  // The tab is still the one the user is in.
  await send("a", { type: "turn-end", ok: true, answer: "" })
  settings({ secondaryVoice: undefined })
  await send("a", text("New one."))
  expect(heard.at(-1)).toBe("cutIn one New one.")
})

test("an untitled session is announced by its project's folder (READ-041)", async () => {
  const { sessions } = setup()
  await sessions.handle({ client: "a", session: { id: "s", project: "/p", root: "/none" }, event: question() })
  expect(heard).toEqual(["enqueue one p has a question."])
})

test("the settings pane: each value it offers is saved, others are not (CTL-019, SET-018)", async () => {
  const { send } = setup()
  const set = (key: string, value: unknown) => send("a", { type: "set", key, value })
  const picks = {
    mode: "first", interrupt: "never", finishParagraph: true, voice: "two", speed: 2, secondaryVoice: "one", secondarySpeed: 3,
    openOnly: false, announceQuestions: false, streaming: true, replyButton: false, answerButton: false,
  }
  for (const [key, value] of Object.entries(picks)) await set(key, value)
  expect(settingsView()).toMatchObject(picks)
  for (const [key, value] of [["mode", "x"], ["voice", "../x"], ["speed", 9], ["openOnly", "yes"], ["projects", true], ["piper", "/x"]] as const)
    await set(key, value)
  expect(settingsView()).toMatchObject(picks)
  expect(readConfig().projects).toEqual(["/p", "/q"])
  await set("secondaryVoice", "")
  await set("secondarySpeed", 0)
  expect(settingsView()).toMatchObject({ secondaryVoice: "", secondarySpeed: 0 })
  const root = join(home, "with-file")
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, ".speak.jsonc"), '{ "replyButton": true }')
  expect(speakers({ project: "/p", root })).toEqual({ reply: true, answer: false })
  await send("a", { type: "speak", args: "reset", lastReply: "" })
  expect(settingsView()).toMatchObject({ replyButton: true, answerButton: true })
  expect(heard.length).toBe(1)
})

test("a pick with an unreadable settings file is said, not saved (SET-017)", async () => {
  const { send } = setup()
  writeFileSync(settingsPath(), "{ broken")
  const quiet = spyOn(console, "error").mockImplementation(() => {})
  await send("a", { type: "set", key: "speed", value: 2 })
  quiet.mockRestore()
  expect(heard).toEqual(["say en_US-amy-medium The settings file can't be read, so nothing was saved."])
})

test("reports that aren't well formed are refused; a time to come is brought back to now", () => {
  const session = { id: "s", project: "/p", root: "/p" }
  const parse = (event: unknown, extra: object = {}) => parseReport({ client: "a", session, event, ...extra })
  expect(parse({ type: "prompt" })).toBeDefined()
  expect(parse({ type: "prompt" }, { session: { ...session, root: "relative" } })).toBeUndefined()
  expect(parse({ type: "prompt" }, { client: "" })).toBeUndefined()
  for (const event of [undefined, { type: "nope" }, { type: "text", id: "x" }, { type: "text", text: "x" }, { type: "active" }])
    expect(parse(event)).toBeUndefined()
  expect(parse({ type: "question", id: "q", question: "Q?", answers: "none" })).toBeUndefined()
  const active = parse({ type: "active", at: Date.now() + 1e9 })!.event as { at: number }
  expect(active.at).toBeLessThanOrEqual(Date.now())
})

// READ-042
const writing = (value: string, extra: object = {}): Event => ({ type: "writing", id: "w", text: value, ...extra })
const row = (value: string, extra: object = {}): Event => ({ type: "text", id: "row", text: value, ...extra })
const end = (answer: string): Event => ({ type: "turn-end", ok: true, id: "row", answer })
const all = { mode: "all", interrupt: "model" }

test("a message is read from its second paragraph on, in the primary voice, as one reading", async () => {
  settings(all)
  const { sessions, send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("One"))
  expect(sessions.isStreaming("a")).toBe(false)
  await send("a", writing("One\n\nT"))
  expect(sessions.isStreaming("a")).toBe(true)
  await send("a", writing("One\n\nTwo\n\nTh"))
  await send("a", row("One\n\nTwo\n\nThree"))
  await send("a", end("One\n\nTwo\n\nThree"))
  expect(heard).toEqual(["cutIn one One", "enqueue one One\nTwo", "enqueue one One\nTwo\nThree"])
  expect(readings.map(({ stream, open, key }) => [stream, open, key])).toEqual([
    ["a:w", true, undefined], ["a:w", true, undefined], ["a:w", false, "row"],
  ])
  expect(sessions.isStreaming("a")).toBe(false)
})

test("nothing is read early with streaming off, in the other modes, where reading is off or in another tab", async () => {
  for (const extra of [{ ...all, streaming: false }, { mode: "full" }, { mode: "first" }, { ...all, projects: [] }]) {
    settings(extra)
    const { send } = setup()
    await send("a", { type: "active", at: Date.now() })
    await send("a", writing("One\n\nTwo"))
  }
  settings({ ...all, openOnly: true })
  const { send } = setup()
  await send("b", { type: "active", at: Date.now() })
  await send("a", writing("One\n\nTwo"))
  expect(heard).toEqual([])
})

test("a message goes on as it began, whatever is set meanwhile, and isn't read again at the end of the turn", async () => {
  settings(all)
  const { send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("One\n\nT"))
  settings({ mode: "full", streaming: false, projects: ["/p"] })
  await send("a", row("One\n\nTwo"))
  await send("a", end("One\n\nTwo"))
  expect(heard).toEqual(["cutIn one One", "enqueue one One\nTwo"])
})

test("a response asked for again goes on where it repeats itself, and is a new message where it doesn't", async () => {
  settings(all)
  const { send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("One\n\nTwo\n\nT"))
  await send("a", writing("One\n\nT", { id: "again" }))
  await send("a", writing("Else\n\nT", { id: "third" }))
  expect(readings.map(({ stream, open, text }) => [stream, open, text])).toEqual([
    ["a:w", true, "One\nTwo"], ["a:w", true, "One\nTwo"], ["a:w", false, "One\nTwo"], ["a:third", true, "Else"],
  ])
})

test("the rest of a message that an ended daemon began isn't read from the start", async () => {
  settings(all)
  const { send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("One\n\nTwo\n\nT", { begun: true }))
  await send("a", row("One\n\nTwo\n\nThree", { begun: true }))
  expect(heard).toEqual([])
})

test("an older message whose kind isn't known yet is read before one in writing", async () => {
  settings(all)
  const { send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", text("Older"))
  await send("a", writing("One\n\nT"))
  expect(heard).toEqual(["cutIn one Older", "cutIn one One"])
})

test("a daemon making way takes the rest of its message and nothing new; the turn's end ends the message", async () => {
  settings(all)
  const { sessions, send } = setup()
  const report = (event: Event) => ({ client: "a", session: { id: "s", project: "/p", root: "/p" }, event })
  await send("a", { type: "active", at: Date.now() })
  expect(sessions.continues(report(writing("One\n\nT")))).toBe(false)
  await send("a", writing("One\n\nT"))
  expect(sessions.continues(report(writing("One\n\nTwo\n\nT")))).toBe(true)
  expect(sessions.continues(report(end("")))).toBe(false)
  expect(readings.at(-1)!.open).toBe(false)
  expect(sessions.isStreaming("a")).toBe(false)
})

test("a response that comes out differently after Stop stays silent; the message after it doesn't", async () => {
  settings(all)
  const { send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("Intro\n\nFirst try\n\nT"))
  reads = false
  heard = []
  await send("a", writing("Intro\n\nSecond try\n\nT", { id: "again" }))
  await send("a", row("Intro\n\nSecond try\n\nThe end"))
  // The player ignores parts of a stopped message.
  expect(readings.every(({ stream }) => stream === "a:w")).toBe(true)
  await send("a", writing("Intro\n\nNew\n\nT", { id: "next" }))
  expect(readings.at(-1)).toMatchObject({ stream: "a:next", text: "Intro\nNew" })
})

test("the agent's next request ends a message whose finished text never came; a tool doesn't", async () => {
  settings(all)
  const { sessions, send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("One\n\nT"))
  await send("a", { type: "tool", asks: false })
  expect(sessions.isStreaming("a")).toBe(true)
  await send("a", { type: "tool", asks: false, isNext: true })
  expect(sessions.isStreaming("a")).toBe(false)
  expect(readings.at(-1)!.open).toBe(false)
})

test("a streamed message that turns out to be an update goes on in the secondary voice; one before a question doesn't", async () => {
  settings(all)
  const { send } = setup()
  await send("a", { type: "active", at: Date.now() })
  await send("a", writing("One\n\nT"))
  await send("a", row("One\n\nTwo"))
  await send("a", { type: "tool", asks: false })
  await send("a", { type: "tool", asks: false })
  expect(heard).toEqual(["cutIn one One", "enqueue one One\nTwo", "enqueue two One\nTwo"])
  heard = []
  await send("a", writing("Three\n\nF", { id: "next" }))
  await send("a", row("Three\n\nFour"))
  await send("a", { type: "tool", asks: true })
  await send("a", { type: "tool", asks: false })
  expect(heard).toEqual(["cutIn one Three", "enqueue one Three\nFour"])
})
