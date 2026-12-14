// Reads replies aloud with Piper in opted-in projects: the final reply's first paragraph, all of it, or
// every message as it is written (the `mode` setting). Questions the agent asks are read in every mode.
// Settings and the opted-in project list live in ~/.config/opencode/speak.json;
// `/speak on|off|again|stop|status|speed <preset>|mode first|full|all|init|reset`, and a Speech page in the
// desktop app's Settings.
// The desktop part (src/gui.tsx) adds a session header button that runs `/speak again`, and stops
// playback through the Speak RPC (rpc.ts) while that session's reply is being read.
import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser"
import { Speak, type SpeakState } from "./rpc.ts"

const CONFIG_PATH = join(homedir(), ".config/opencode/speak.json")
const PIPER_HOME = join(homedir(), ".local/share/piper")

interface Config {
  voice: string
  // Reads updates when set and installed (READ-026); unset reads everything in `voice`.
  secondaryVoice?: string
  // One of SPEEDS' keys, for updates (READ-031); unset follows `speed`.
  secondarySpeed?: number
  piper: string
  voicesDir: string
  // One of SPEEDS' keys.
  speed: number
  mode: Mode
  interrupt: Interrupt
  // When a new model message cuts in: finish the current paragraph first (true) or stop at once.
  finishParagraph: boolean
  // Read automatically only for the session a desktop window is showing (not other tabs, background or API sessions).
  openOnly: boolean
  // Say "<session> has a question." for questions in sessions that aren't read automatically (READ-017).
  announceQuestions: boolean
  projects: string[]
}

// What is read automatically in opted-in projects: the final reply's first paragraph, the whole final
// reply, or every message of the turn as it is written (final one in full).
type Mode = "first" | "full" | "all"
const MODES: Mode[] = ["first", "full", "all"]

// What cuts off a reading in progress: a new model message, a prompt you send, either, or nothing (new
// messages then wait in line). Explicit requests (buttons, `/speak again`) always cut in.
type Interrupt = "both" | "model" | "user" | "never"
const INTERRUPTS: Interrupt[] = ["both", "model", "user", "never"]

const DEFAULTS: Config = {
  voice: "en_US-amy-medium",
  piper: join(PIPER_HOME, "venv/bin/piper"),
  voicesDir: join(PIPER_HOME, "voices"),
  speed: 1.4,
  mode: "all",
  interrupt: "model",
  finishParagraph: false,
  openOnly: true,
  announceQuestions: true,
  projects: [],
}

// Piper's --length-scale doesn't map to speed as 1/speed, so each preset's value was timed for Amy
// (3 paragraphs x 3 runs). Piper flattens out near 2.7x, so presets above 2x add ffmpeg's
// pitch-preserving atempo on top of Piper's 2x, which measured exact.
export const SPEEDS = new Map<number, { lengthScale: number; tempo?: number }>([
  [1, { lengthScale: 1 }],
  [1.1, { lengthScale: 0.87 }],
  [1.2, { lengthScale: 0.775 }],
  [1.3, { lengthScale: 0.7 }],
  [1.4, { lengthScale: 0.64 }],
  [1.5, { lengthScale: 0.595 }],
  [1.75, { lengthScale: 0.475 }],
  [2, { lengthScale: 0.39 }],
  [2.5, { lengthScale: 0.39, tempo: 1.25 }],
  [3, { lengthScale: 0.39, tempo: 1.5 }],
  [4, { lengthScale: 0.39, tempo: 2 }],
])

function readConfig(): Config {
  try {
    const config: Config = { ...DEFAULTS, ...JSON.parse(readFileSync(CONFIG_PATH, "utf8")) }
    if (!SPEEDS.has(config.speed)) config.speed = DEFAULTS.speed
    if (!MODES.includes(config.mode)) config.mode = DEFAULTS.mode
    if (!INTERRUPTS.includes(config.interrupt)) config.interrupt = DEFAULTS.interrupt
    if (typeof config.finishParagraph !== "boolean") config.finishParagraph = DEFAULTS.finishParagraph
    if (typeof config.announceQuestions !== "boolean") config.announceQuestions = DEFAULTS.announceQuestions
    if (typeof config.secondaryVoice !== "string" || !config.secondaryVoice) delete config.secondaryVoice
    if (!SPEEDS.has(config.secondarySpeed as number)) delete config.secondarySpeed
    return config
  } catch {
    return { ...DEFAULTS }
  }
}

function writeConfig(config: Config) {
  mkdirSync(dirname(CONFIG_PATH), { recursive: true })
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n")
}

// A project's `.speak.jsonc` at its root overrides the app settings for that project. Every key is
// optional; a missing or invalid one falls back to the app setting. Read on each use, so edits apply at once.
export interface ProjectSettings {
  enabled?: boolean
  mode?: Mode
  interrupt?: Interrupt
  finishParagraph?: boolean
  speed?: number
  voice?: string
  // `""` reads updates in the primary voice even where the app sets a secondary one (SET-012).
  secondaryVoice?: string
  secondarySpeed?: number
  selectionButton?: boolean
  replyButton?: boolean
  answerButton?: boolean
}

// JSONC, so the file can carry comments; trailing commas are allowed too.
export const PROJECT_FILE = ".speak.jsonc"

export function readProject(root: string): ProjectSettings {
  let text: string
  try {
    text = readFileSync(join(root, PROJECT_FILE), "utf8")
  } catch {
    return {}
  }
  const errors: ParseError[] = []
  const raw: any = parseJsonc(text, errors, { allowTrailingComma: true })
  if (errors.length) {
    console.error(`[speak] ${root}/${PROJECT_FILE}: ${printParseErrorCode(errors[0]!.error)} at offset ${errors[0]!.offset}`)
    return {}
  }
  const settings: ProjectSettings = {}
  if (typeof raw?.enabled === "boolean") settings.enabled = raw.enabled
  if (MODES.includes(raw?.mode)) settings.mode = raw.mode
  if (INTERRUPTS.includes(raw?.interrupt)) settings.interrupt = raw.interrupt
  if (typeof raw?.finishParagraph === "boolean") settings.finishParagraph = raw.finishParagraph
  if (SPEEDS.has(raw?.speed)) settings.speed = raw.speed
  if (typeof raw?.voice === "string" && installed(raw.voice)) settings.voice = raw.voice
  if (raw?.secondaryVoice === "" || (typeof raw?.secondaryVoice === "string" && installed(raw.secondaryVoice)))
    settings.secondaryVoice = raw.secondaryVoice
  if (SPEEDS.has(raw?.secondarySpeed)) settings.secondarySpeed = raw.secondarySpeed
  if (typeof raw?.selectionButton === "boolean") settings.selectionButton = raw.selectionButton
  if (typeof raw?.replyButton === "boolean") settings.replyButton = raw.replyButton
  if (typeof raw?.answerButton === "boolean") settings.answerButton = raw.answerButton
  return settings
}

// The commented file `/speak init` writes, holding the values in effect so creating it changes nothing.
// The speaker-button switches live in the desktop app's store, out of the server's sight, so their keys are
// written commented out rather than guessed.
function projectTemplate(
  values: Required<
    Omit<ProjectSettings, "selectionButton" | "replyButton" | "answerButton" | "secondaryVoice" | "secondarySpeed">
  > &
    Pick<ProjectSettings, "secondaryVoice" | "secondarySpeed">,
): string {
  const speeds = [...SPEEDS.keys()].join(", ")
  const secondary = values.secondaryVoice
    ? `"secondaryVoice": ${JSON.stringify(values.secondaryVoice)},`
    : `// "secondaryVoice": "",`
  const secondarySpeed = values.secondarySpeed
    ? `"secondarySpeed": ${values.secondarySpeed},`
    : `// "secondarySpeed": ${values.speed},`
  return `// Read-aloud settings for this project (OpenCode "speak" plugin). Each key overrides the app's
// Settings > Speech value for this project only; leave a key out to use the app's value.
{
  // Read replies aloud automatically in this project (replaces \`/speak on|off\`).
  "enabled": ${values.enabled},

  // What is read automatically: "first" (first paragraph of the final reply),
  // "full" (the whole final reply) or "all" (every message as it's written).
  "mode": ${JSON.stringify(values.mode)},

  // What stops a reading in progress: "both" (a new model message or a prompt you send),
  // "model" (only a new model message), "user" (only a prompt you send) or "never"
  // (new messages wait until the current reading ends).
  "interrupt": ${JSON.stringify(values.interrupt)},

  // When a new model message stops a reading: true finishes the current paragraph first, false
  // stops at once. Either way the new message starts after 500 ms of silence.
  "finishParagraph": ${values.finishParagraph},

  // One of ${speeds}.
  "speed": ${values.speed},

  // A Piper voice already downloaded to ${readConfig().voicesDir.replace(homedir(), "~")}.
  "voice": ${JSON.stringify(values.voice)},

  // Another downloaded voice for the agent's progress updates, the messages it writes before using a
  // tool; "" reads them in "voice" too.
  ${secondary}

  // The updates' speed, one of the speeds above; left out, updates follow "speed".
  ${secondarySpeed}

  // Speaker button next to Quote on a text selection, next to Copy under each reply, and on each
  // answer of a question. Uncomment to override the app's switches for this project.
  // "selectionButton": true,
  // "replyButton": true,
  // "answerButton": true,
}
`
}

// Only presets are accepted; returns whether the speed was saved. Applies from the next speech.
function setSpeed(speed: number): boolean {
  if (!SPEEDS.has(speed)) return false
  writeConfig({ ...readConfig(), speed })
  return true
}

// `/speak reset` (CTL-013): every app setting back to its default, except the opted-in projects and
// the Piper paths, which are about the machine rather than taste.
function resetConfig() {
  const { projects, piper, voicesDir } = readConfig()
  writeConfig({ ...DEFAULTS, projects, piper, voicesDir })
}

const MODE_NAMES: Record<Mode, string> = {
  first: "Reading the first paragraph of the final reply.",
  full: "Reading the full final reply.",
  all: "Reading every message as it is written.",
}

function setInterrupt(interrupt: string): boolean {
  if (!INTERRUPTS.includes(interrupt as Interrupt)) return false
  writeConfig({ ...readConfig(), interrupt: interrupt as Interrupt })
  return true
}

function setMode(mode: string): boolean {
  if (!MODES.includes(mode as Mode)) return false
  writeConfig({ ...readConfig(), mode: mode as Mode })
  return true
}

// The server loads one plugin instance per location, all in one process: share the player, its
// state and the seen-event set so a reply is spoken once and only one voice plays at a time.
// How long a message may wait for its kind before it reads in the primary voice (READ-030).
const HOLD_MS = 3000

// Sends an RPC event (rpc.ts) to the desktop app.
type Emit = (name: "changed" | "reset", data: object) => Promise<void>
const shared: {
  player?: ChildProcess[]
  // Live messages waiting for the current one to finish ("all" mode).
  queue: Reading[]
  // The reading in progress, the 500 ms pause before a cut-in message, and whether a cut-in is pending.
  current?: Current
  gap?: ReturnType<typeof setTimeout>
  switching?: boolean
  // The session each desktop window shows, with when the window last reported it.
  windows: Map<string, { ids: string[]; at: number }>
  // Questions answered or dismissed; their readings are skipped if they haven't started (READ-016).
  closedForms: Set<string>
  // The question set open in each session (the asking one and its top-level one), so a later question
  // read from the desktop app stops when the set is answered.
  openForms: Map<string, string>
  // Steps by assistant message ID, with the messages waiting for their kind (READ-026).
  steps: Map<string, Step>
  holdMs: number
  // Counts stop() calls, so an asked-for reading that waited on a lookup yields to a later stop.
  stops: number
  state: SpeakState
  seen: Set<string>
  senders: Set<Emit>
} = ((globalThis as any).__speakPlugin ??= {})
shared.queue ??= []
shared.windows ??= new Map()
shared.closedForms ??= new Set()
shared.openForms ??= new Map()
shared.steps ??= new Map()
shared.holdMs ??= HOLD_MS
shared.stops ??= 0

// Windows report every minute; one silent for two is treated as closed (crashed or killed).
const WINDOW_STALE_MS = 120_000

function openInApp(sessionID: string): boolean {
  const now = Date.now()
  for (const [id, window] of shared.windows) {
    if (now - window.at > WINDOW_STALE_MS) shared.windows.delete(id)
    else if (window.ids.includes(sessionID)) return true
  }
  return false
}
shared.seen ??= new Set()
shared.senders ??= new Set()
shared.state ??= { speaking: false }

// One event is enough: desktop clients receive RPC events from every location.
function send(name: "changed" | "reset", data: object) {
  for (const emit of shared.senders) {
    emit(name, data).catch(() => shared.senders.delete(emit))
    break
  }
}

function setState(state: SpeakState) {
  shared.state = state
  send("changed", state)
}

// Silence before a message that cut in on another one.
const SWITCH_GAP_MS = 500

// Voice and speed for one reading; a project's .speak.jsonc can change both.
interface Sound {
  voice: string
  speed: number
}

interface Reading {
  text: string
  sound: Sound
  sessionID?: string
  // Names the speaker button that asked for it, so only that button pulses.
  key?: string
  // The question this reads, so answering it can stop it.
  formID?: string
}

// Each paragraph (line) plays as its own Piper run, so a reading can stop cleanly at a paragraph's end.
interface Current extends Reading {
  paragraphs: string[]
  index: number
}

function stop() {
  shared.stops++
  shared.queue = []
  clearTimeout(shared.gap)
  shared.gap = undefined
  shared.switching = false
  const wasSpeaking = shared.current !== undefined || shared.player !== undefined
  const player = shared.player
  shared.player = undefined
  shared.current = undefined
  for (const child of player ?? []) child.kill()
  if (wasSpeaking) setState({ speaking: false })
}

const busy = () => shared.current !== undefined || shared.gap !== undefined

// Cuts off whatever is playing, at once.
function say(reading: Reading) {
  stop()
  begin(reading)
}

// Plays after whatever is playing.
function enqueue(reading: Reading) {
  if (busy()) shared.queue.push(reading)
  else begin(reading)
}

// A new model message taking over: the current reading ends after its paragraph (`finish`) or at once,
// then SWITCH_GAP_MS of silence, then the new message. Messages arriving meanwhile wait in line after it.
function cutIn(reading: Reading, finish: boolean) {
  if (!busy()) return begin(reading)
  shared.queue.push(reading)
  if (shared.switching || !shared.current) return
  shared.switching = true
  shared.current.paragraphs = shared.current.paragraphs.slice(0, shared.current.index + 1)
  if (!finish) for (const child of shared.player ?? []) child.kill()
}

// A question was answered or dismissed: drop its reading, waiting or playing; the rest plays on (READ-016).
function closeForm(formID: string) {
  if (shared.closedForms.size > 200) shared.closedForms.clear()
  shared.closedForms.add(formID)
  for (const [sessionID, id] of shared.openForms) if (id === formID) shared.openForms.delete(sessionID)
  shared.queue = shared.queue.filter((reading) => reading.formID !== formID)
  const current = shared.current
  if (current?.formID !== formID) return
  current.paragraphs = current.paragraphs.slice(0, current.index + 1)
  // The player's exit then moves on to the next reading.
  for (const child of shared.player ?? []) child.kill()
}

function begin(reading: Reading): void {
  const paragraphs = reading.text.split("\n").filter((line) => line.trim())
  if (!paragraphs.length || (reading.formID && shared.closedForms.has(reading.formID))) return next()
  shared.current = { ...reading, paragraphs, index: 0 }
  const state: SpeakState = { speaking: true }
  if (reading.sessionID) state.sessionID = reading.sessionID
  if (reading.key) state.key = reading.key
  setState(state)
  playParagraph()
}

// Called when nothing is left of the current reading.
function next(): void {
  shared.current = undefined
  const item = shared.queue.shift()
  const pause = shared.switching
  shared.switching = false
  if (!item) return setState({ speaking: false })
  if (!pause) return begin(item)
  shared.gap = setTimeout(() => {
    shared.gap = undefined
    begin(item)
  }, SWITCH_GAP_MS)
}

// What a message is, by the agent's next action after it (READ-026): a tool other than a question makes
// it an update; a question, or the end of the turn, makes it final; a step that ends in tool calls with
// nothing after the message means the agent goes on, so it's an update too.
export type Kind = "update" | "final"
export function kindOf(next: { tool: string } | { finish?: string }): Kind {
  if ("tool" in next) return next.tool === "question" ? "final" : "update"
  return next.finish === "tool-calls" ? "update" : "final"
}

// The kind of the reply part a speaker or a selection belongs to (READ-028). The app (2.5.1) names an
// assistant message's text parts `<messageID>:text:<n>`, n counting its text contents only; anything
// else (user and reasoning parts, messages no longer in the context) reads as final.
export function partKind(messages: readonly any[], partID: string): Kind {
  const match = /^(.+):text:(\d+)$/.exec(partID)
  const message = match && messages.find((m) => m?.type === "assistant" && m.id === match[1])
  if (!message) return "final"
  const content: any[] = Array.isArray(message.content) ? message.content : []
  let texts = -1
  const at = content.findIndex((part) => part?.type === "text" && ++texts === Number(match![2]))
  if (at < 0) return "final"
  const tool = content.slice(at + 1).find((part) => part?.type === "tool")
  return kindOf(tool ? { tool: String(tool.name) } : { finish: message.finish })
}

// While a secondary voice is in use, a finished message waits here until its next action shows which
// voice reads it, at most `shared.holdMs` (READ-030; tests shorten it). Kept per step (one assistant
// message) in shared state, so a reload keeps it and every instance can settle it, once.
// A finished step stays this long: the owning instance may hold its message after a faster instance
// has already handled the step's end.
const KEEP_MS = 10_000
const MAX_STEPS = 150

interface Held {
  ordinal: number
  // In the primary voice; `secondary` replaces it for an update.
  reading: Reading
  secondary: Sound
  // How the instance that held it reads a new model message (interrupt settings at the time).
  play: (reading: Reading) => void
  timer: ReturnType<typeof setTimeout>
  expired?: boolean
}

interface Step {
  sessionID: string
  // Text and tool starts in order, keyed by event ID, as every instance records every event.
  marks: Map<string, { text: number } | { tool: string }>
  held: Held[]
  finish?: string
  // Failed or the turn ended: whatever still waits is final (READ-029).
  closed?: boolean
  // When it finished, for sweeping.
  done?: number
}

function stepOf(messageID: string, sessionID: string): Step {
  let step = shared.steps.get(messageID)
  if (step) return step
  const now = Date.now()
  for (const [id, old] of shared.steps)
    if (!old.held.length && old.done && now - old.done > KEEP_MS) shared.steps.delete(id)
  // Oldest first (insertion order); steps with waiting messages stay.
  for (const [id, old] of shared.steps) {
    if (shared.steps.size < MAX_STEPS) break
    if (!old.held.length) shared.steps.delete(id)
  }
  step = { sessionID, marks: new Map(), held: [] }
  shared.steps.set(messageID, step)
  return step
}

// The first tool started after the text at `ordinal`; any tool if that text's start was missed.
function toolAfter(step: Step, ordinal: number): string | undefined {
  const marks = [...step.marks.values()]
  let after = !marks.some((mark) => "text" in mark && mark.text === ordinal)
  for (const mark of marks) {
    if ("tool" in mark) {
      if (after) return mark.tool
    } else if (mark.text === ordinal) after = true
  }
  return undefined
}

// Reads the step's waiting messages in order, as far as their kind is known.
function settle(messageID: string) {
  const step = shared.steps.get(messageID)
  if (!step) return
  while (step.held.length) {
    const held = step.held[0]!
    const tool = toolAfter(step, held.ordinal)
    const kind: Kind | undefined =
      tool !== undefined
        ? kindOf({ tool })
        : step.finish
          ? kindOf({ finish: step.finish })
          : step.closed || held.expired
            ? "final"
            : undefined
    if (!kind) break
    step.held.shift()
    clearTimeout(held.timer)
    held.play(kind === "update" ? { ...held.reading, sound: held.secondary } : held.reading)
  }
  if (step.finish || step.closed) step.done ??= Date.now()
}

// `written` is when the message's event came in, so the time spent looking up its session counts.
function hold(
  messageID: string,
  ordinal: number,
  written: number,
  reading: Reading,
  secondary: Sound,
  play: Held["play"],
) {
  const step = stepOf(messageID, reading.sessionID!)
  const wait = Math.max(0, written + shared.holdMs - Date.now())
  const held: Held = {
    ordinal,
    reading,
    secondary,
    play,
    // Outside the event loop's try/catch, so a failure here mustn't escape into the server.
    timer: setTimeout(() => {
      try {
        held.expired = true
        settle(messageID)
      } catch (err) {
        console.error(`[speak] ${(err as Error).message}`)
      }
    }, wait),
  }
  step.held.push(held)
  settle(messageID)
}

// The turn is over: what still waits in its steps is final.
function closeSession(sessionID: string) {
  for (const [id, step] of shared.steps)
    if (step.sessionID === sessionID) {
      step.closed = true
      settle(id)
    }
}

// A prompt that stops reading drops what still waits in its session, Stop in every session: without a
// secondary voice those messages would already be playing. Marks stay, for messages still to come.
function dropHeld(sessionID?: string) {
  for (const step of shared.steps.values())
    if (!sessionID || step.sessionID === sessionID) {
      for (const held of step.held) clearTimeout(held.timer)
      step.held = []
    }
}

function voicePath(voice: string, dir = readConfig().voicesDir): string {
  return join(dir, `${voice}.onnx`)
}

// Piper needs the model and its .json beside it.
function installed(voice: string, dir = readConfig().voicesDir): boolean {
  const path = voicePath(voice, dir)
  return !!voice && !/[\\/]/.test(voice) && existsSync(path) && existsSync(`${path}.json`)
}

export function installedVoices(): string[] {
  const dir = readConfig().voicesDir
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".onnx"))
      .map((name) => name.slice(0, -".onnx".length))
      .filter((voice) => installed(voice, dir))
      .sort()
  } catch {
    return []
  }
}

// The app's primary voice, or the default when it isn't installed (READ-027).
function appVoice(config: Config): string {
  return installed(config.voice, config.voicesDir) ? config.voice : DEFAULTS.voice
}

// The secondary voice in effect, or undefined when updates are read in the primary voice (READ-026,
// READ-027): the project file's value wins, `""` meaning "same as primary".
export function secondaryOf(
  primary: string,
  file: string | undefined,
  app: string | undefined,
  dir = readConfig().voicesDir,
): string | undefined {
  const voice = file ?? app
  return voice && voice !== primary && installed(voice, dir) ? voice : undefined
}

// Voices differ in sample rate (Amy is 22050 Hz); Piper writes it next to the model.
function sampleRate(voice: string): number {
  try {
    return JSON.parse(readFileSync(`${voicePath(voice)}.json`, "utf8")).audio.sample_rate ?? 22050
  } catch {
    return 22050
  }
}

function playParagraph() {
  const current = shared.current!
  const config = readConfig()
  const rate = String(sampleRate(current.sound.voice))
  const { lengthScale, tempo } = SPEEDS.get(current.sound.speed) ?? SPEEDS.get(1)!
  const args = ["--model", voicePath(current.sound.voice), "--length-scale", String(lengthScale), "--output-raw"]
  const piper = spawn(config.piper, args, { stdio: ["pipe", "pipe", "ignore"] })
  const play = spawn("pw-play", ["--raw", "--rate", rate, "--channels", "1", "--format", "s16", "-"], {
    stdio: ["pipe", "ignore", "ignore"],
  })
  const raw = ["-f", "s16le", "-ar", rate, "-ac", "1"]
  const stretch = tempo
    ? spawn("ffmpeg", ["-loglevel", "error", ...raw, "-i", "-", "-filter:a", `atempo=${tempo}`, ...raw, "-"], {
        stdio: ["pipe", "pipe", "ignore"],
      })
    : undefined
  if (stretch) {
    piper.stdout!.pipe(stretch.stdin!)
    stretch.stdout!.pipe(play.stdin!)
    stretch.on("error", (err) => console.error(`[speak] ffmpeg failed: ${err.message}`))
    stretch.stdin!.on("error", () => {})
  } else {
    piper.stdout!.pipe(play.stdin!)
  }
  piper.on("error", (err) => console.error(`[speak] piper failed: ${err.message}`))
  play.on("error", (err) => console.error(`[speak] pw-play failed: ${err.message}`))
  play.stdin!.on("error", () => {})
  piper.stdin!.end(current.paragraphs[current.index])
  const player = stretch ? [piper, stretch, play] : [piper, play]
  shared.player = player
  play.on("exit", () => {
    // stop() clears shared.player first, so a stopped paragraph never advances.
    if (shared.player !== player) return
    shared.player = undefined
    if (shared.current !== current) return
    if (++current.index < current.paragraphs.length) playParagraph()
    else next()
  })
}

// Readable blocks of a Markdown reply: code, tables and rules dropped, syntax that sounds bad read aloud stripped.
function proseBlocks(markdown: string): { heading: boolean; text: string }[] {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, "\n\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((b) => b && !b.startsWith("|") && !/^([-*_]\s*){3,}$/.test(b) && /[a-z]/i.test(b))
    .map((b) => ({ heading: /^#{1,6}\s/.test(b), text: speakable(b.replace(/^#{1,6}\s+/, "")) }))
    .filter((b) => b.text)
}

export function firstParagraph(markdown: string): string | undefined {
  return proseBlocks(markdown).find((b) => !b.heading)?.text
}

// The whole reply, one paragraph per line: Piper speaks each line as soon as it is synthesized.
export function wholeReply(markdown: string): string {
  return proseBlocks(markdown)
    .map((b) => (b.heading && !/[.!?:]$/.test(b.text) ? `${b.text}.` : b.text))
    .join("\n")
}

// The question tool's mark on the answer it recommends, at the end of the label.
const RECOMMENDED = /\s*\(recommended\)\s*$/i

// An offered answer of a question, as the form and the question box show it.
export interface Answer {
  label: string
  description?: string
}

// A question as read aloud (READ-025): the question, then each answer marked "(Recommended)" as its
// label and description, the first after "Recommended:", one paragraph each; just the question when
// none is marked.
export function questionReading(question: string, answers: readonly Answer[]): string | undefined {
  const text = wholeReply(question)
  if (!text) return undefined
  const sentence = (part: string) => (part && !/[.!?]$/.test(part) ? `${part}.` : part)
  const marked = answers
    .filter((answer) => RECOMMENDED.test(answer.label))
    .map((answer) => {
      const label = speakable(answer.label.replace(RECOMMENDED, "")).replace(/[.!?:;,]+$/, "")
      return [sentence(label), sentence(speakable(answer.description ?? ""))].filter(Boolean).join(" ")
    })
    .filter(Boolean)
  return [text, ...marked.map((line, i) => (i === 0 ? `Recommended: ${line}` : line))].join("\n")
}

// What to read when the agent asks: the first question of the set; later ones are read as the user moves
// to them (the `question` RPC). The question tool's form (OpenCode 2.5.1) has one field per question, the
// question in `description`, its short header in `title`, and the answers in `options`.
export function questionText(form: any): string | undefined {
  if (form?.metadata?.kind !== "question") return undefined
  const field = form.fields?.[0]
  const answers: Answer[] = (Array.isArray(field?.options) ? field.options : []).map((option: any) => ({
    label: String(option?.label ?? ""),
    description: typeof option?.description === "string" ? option.description : undefined,
  }))
  return (
    questionReading(String(field?.description ?? ""), answers) ?? questionReading(String(field?.title ?? ""), answers)
  )
}

// Said for a question in a session that isn't read automatically, or in a subagent (READ-017, READ-018).
export function announcement(title: unknown): string {
  const name = typeof title === "string" ? speakable(title).replace(/[.!?:;,]+$/, "") : ""
  return name ? `${name} has a question.` : "A session has a question."
}

function speakable(block: string): string {
  return block
    .replace(/<[^>]+>/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__|\*|_|~~)(\S[\s\S]*?\S|\S)\1/g, "$2")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i, lines) => (i < lines.length - 1 && !/[.!?:;,]$/.test(line) ? `${line}.` : line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}

function lastReplyText(messages: readonly any[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.type === "user") break
    if (message.type !== "assistant") continue
    const text = (message.content ?? [])
      .filter((part: any) => part.type === "text")
      .map((part: any) => part.text)
      .join("\n\n")
      .trim()
    if (text) return text
  }
  return ""
}

export default {
  id: "speak",
  async setup(ctx: any) {
    const project: string = ctx.location.project?.canonical ?? ctx.location.directory
    // A worktree has its own checkout of .speak.jsonc, so read it from this checkout, not the canonical one.
    const root: string = ctx.location.project?.directory ?? ctx.location.directory

    // App settings with this project's .speak.jsonc on top.
    const effective = () => {
      const config = readConfig()
      const file = readProject(root)
      const speed = file.speed ?? config.speed
      const secondarySpeed = file.secondarySpeed ?? config.secondarySpeed
      const voice = file.voice ?? appVoice(config)
      const secondary = secondaryOf(voice, file.secondaryVoice, config.secondaryVoice, config.voicesDir)
      return {
        file,
        enabled: file.enabled ?? config.projects.includes(project),
        mode: file.mode ?? config.mode,
        interrupt: file.interrupt ?? config.interrupt,
        finishParagraph: file.finishParagraph ?? config.finishParagraph,
        openOnly: config.openOnly,
        announceQuestions: config.announceQuestions,
        sound: { voice, speed } as Sound,
        // Updates' voice (READ-026); undefined reads them in `sound`.
        secondary: secondary ? ({ voice: secondary, speed: secondarySpeed ?? speed } as Sound) : undefined,
        // Picked for updates (READ-031); undefined follows the primary speed.
        secondarySpeed,
      }
    }
    const optedIn = () => effective().enabled
    // Spoken after `/speak` saves an app setting that the project file still overrides.
    const overridden = (what: string) => `Saved, but this project's speak file keeps ${what}.`

    // Every instance sees every session's events, and events carry no location: only the
    // instance for the session's own project handles it, and only for top-level sessions.
    const getSession = async (sessionID: string): Promise<any> => {
      const response = await ctx.session.get({ sessionID })
      return response?.data ?? response
    }
    const owns = (session: any) => {
      if (session.projectID && ctx.location.project?.id) return session.projectID === ctx.location.project.id
      return session.location?.directory === ctx.location.directory
    }
    const ownsSession = async (sessionID: string) => {
      const session = await getSession(sessionID)
      return !!session && !session.parentID && owns(session)
    }
    // The top-level session above a subagent's (the session itself if it has none).
    const topOf = async (session: any) => {
      for (let depth = 0; session?.parentID && depth < 10; depth++) session = await getSession(session.parentID)
      return session && !session.parentID ? session : undefined
    }

    await ctx.command.transform((editor: any) => {
      editor.add({
        name: "speak",
        description:
          "Read replies aloud in this project: on, off, again, stop, status, speed <1-4>, mode first|full|all, init, reset",
        execute: async ({ sessionID, prompt }: any) => {
          const arg = String(prompt?.text ?? "").trim().toLowerCase()
          const config = readConfig()
          const now = effective()
          const speak = (text: string) => say({ text, sound: effective().sound })
          if (arg === "init") {
            const path = join(root, PROJECT_FILE)
            if (existsSync(path)) {
              speak("This project already has a speak file.")
              return
            }
            const { enabled, mode, interrupt, finishParagraph, sound, secondary, secondarySpeed } = now
            writeFileSync(
              path,
              projectTemplate({
                enabled,
                mode,
                interrupt,
                finishParagraph,
                speed: sound.speed,
                voice: sound.voice,
                secondaryVoice: secondary?.voice,
                secondarySpeed,
              }),
            )
            speak("Created the speak file for this project.")
          } else if (arg === "mode") {
            speak(MODE_NAMES[now.mode])
          } else if (arg.startsWith("mode ")) {
            const mode = arg.slice(5).trim()
            if (!setMode(mode)) speak("Choose a mode of first, full or all.")
            else if (now.file.mode && now.file.mode !== mode) speak(overridden(`the mode ${now.file.mode}`))
            else speak(MODE_NAMES[mode as Mode])
          } else if (arg === "speed") {
            speak(`Speed is ${now.sound.speed} times.`)
          } else if (arg.startsWith("speed ")) {
            const speed = Number(arg.slice(6).trim().replace(/x$/, ""))
            if (!setSpeed(speed)) speak(`Choose a speed of ${[...SPEEDS.keys()].join(", ")} times.`)
            else if (now.file.speed && now.file.speed !== speed) speak(overridden(`${now.file.speed} times`))
            else speak(`Speed set to ${speed} times.`)
          } else if (arg === "again") {
            // On request, so it works in projects that are not opted in.
            const messages = await ctx.session.context({ sessionID })
            const text = wholeReply(lastReplyText(messages?.data ?? messages))
            say({ text: text || "There is no reply to read yet.", sound: now.sound, sessionID })
          } else if (arg === "on" || arg === "off") {
            const on = arg === "on"
            config.projects = config.projects.filter((p) => p !== project)
            if (on) config.projects.push(project)
            writeConfig(config)
            if (now.file.enabled !== undefined && now.file.enabled !== on)
              speak(overridden(`speech ${now.file.enabled ? "on" : "off"}`))
            else speak(`Speech is ${arg} for this project.`)
          } else if (arg === "stop") {
            stop()
            dropHeld()
          } else if (arg === "reset") {
            resetConfig()
            // The speaker switches live in the desktop app's stores; it resets them on this event.
            send("reset", {})
            // `enabled` isn't a setting reset touches, so it doesn't count as overriding one.
            speak(
              Object.keys(now.file).some((key) => key !== "enabled")
                ? "Settings are back to their defaults. This project's speak file still overrides some of them."
                : "Settings are back to their defaults.",
            )
          } else {
            speak(optedIn() ? "Speech is on for this project." : "Speech is off for this project.")
          }
        },
      })
    })

    const rpc = await ctx.rpc.register(Speak, {
      status: async () => shared.state,
      stop: async () => {
        stop()
        dropHeld()
        return {}
      },
      say: async (input: unknown) => {
        const { text, sessionID, key, partID } = input as {
          text: string
          sessionID?: string
          key?: string
          partID?: string
        }
        // Rendered text, not Markdown: keep one line per paragraph for Piper, drop the rest of the whitespace.
        const lines = text
          .split(/\n\s*\n|\n/)
          .map((line) => line.replace(/\s+/g, " ").trim())
          .filter(Boolean)
        if (!lines.length) return {}
        const { sound, secondary } = effective()
        let voice = sound
        // An update sounds the same asked for as read automatically (READ-028).
        if (secondary && sessionID && partID && /:text:\d+$/.test(partID)) {
          const stops = shared.stops
          try {
            const messages = await ctx.session.context({ sessionID })
            if (partKind(messages?.data ?? messages ?? [], partID) === "update") voice = secondary
          } catch {}
          // Stopped, or another reading started, during the lookup.
          if (shared.stops !== stops) return {}
        }
        say({ text: lines.join("\n"), sound: voice, sessionID, key })
        return {}
      },
      // A question from the desktop app's question box (READ-024, CTL-014): one the user moved to
      // (`asked` false; read only where automatic reading is on) or the question speaker (`asked` true).
      // Either way it cuts off what plays: the user moved on or asked.
      question: async (input: unknown) => {
        const { question, answers, sessionID, key, asked } = input as {
          question: string
          answers: Answer[]
          sessionID?: string
          key?: string
          asked?: boolean
        }
        if (!asked && !effective().enabled) return {}
        const text = questionReading(question, answers)
        const formID = sessionID ? shared.openForms.get(sessionID) : undefined
        if (text) say({ text, sound: effective().sound, sessionID, key, formID: asked ? undefined : formID })
        return {}
      },
      project: async () => readProject(root),
      speed: async () => ({ speed: readConfig().speed, speeds: [...SPEEDS.keys()] }),
      setSpeed: async (input: unknown) => {
        setSpeed((input as { speed: number }).speed)
        return {}
      },
      openSessions: async (input: unknown) => {
        const { window, ids } = input as { window: string; ids: string[] }
        if (ids.length) shared.windows.set(window, { ids, at: Date.now() })
        else shared.windows.delete(window)
        return {}
      },
      // The Speech page's voice rows (SET-010, SET-011): app values, voices checked on the server.
      voices: async () => ({ voices: installedVoices(), voicesDir: readConfig().voicesDir.replace(homedir(), "~") }),
      voice: async () => ({ voice: appVoice(readConfig()) }),
      setVoice: async (input: unknown) => {
        const { voice } = input as { voice: string }
        if (installed(voice)) writeConfig({ ...readConfig(), voice })
        return {}
      },
      secondaryVoice: async () => {
        const config = readConfig()
        const voice = secondaryOf(appVoice(config), undefined, config.secondaryVoice, config.voicesDir)
        return { secondaryVoice: voice ?? "" }
      },
      setSecondaryVoice: async (input: unknown) => {
        const { secondaryVoice } = input as { secondaryVoice: string }
        const config = readConfig()
        if (secondaryVoice === "") delete config.secondaryVoice
        else if (installed(secondaryVoice)) config.secondaryVoice = secondaryVoice
        else return {}
        writeConfig(config)
        return {}
      },
      // 0 is "Same as primary" (READ-031, SET-013).
      secondarySpeed: async () => ({ secondarySpeed: readConfig().secondarySpeed ?? 0 }),
      setSecondarySpeed: async (input: unknown) => {
        const { secondarySpeed } = input as { secondarySpeed: number }
        const config = readConfig()
        if (secondarySpeed === 0) delete config.secondarySpeed
        else if (SPEEDS.has(secondarySpeed)) config.secondarySpeed = secondarySpeed
        else return {}
        writeConfig(config)
        return {}
      },
      openOnly: async () => ({ openOnly: readConfig().openOnly }),
      setOpenOnly: async (input: unknown) => {
        writeConfig({ ...readConfig(), openOnly: (input as { openOnly: boolean }).openOnly === true })
        return {}
      },
      announceQuestions: async () => ({ announceQuestions: readConfig().announceQuestions }),
      setAnnounceQuestions: async (input: unknown) => {
        const announceQuestions = (input as { announceQuestions: boolean }).announceQuestions === true
        writeConfig({ ...readConfig(), announceQuestions })
        return {}
      },
      finishParagraph: async () => ({ finishParagraph: readConfig().finishParagraph }),
      setFinishParagraph: async (input: unknown) => {
        writeConfig({ ...readConfig(), finishParagraph: (input as { finishParagraph: boolean }).finishParagraph === true })
        return {}
      },
      interrupt: async () => ({ interrupt: readConfig().interrupt }),
      setInterrupt: async (input: unknown) => {
        setInterrupt((input as { interrupt: string }).interrupt)
        return {}
      },
      mode: async () => ({ mode: readConfig().mode }),
      setMode: async (input: unknown) => {
        setMode((input as { mode: string }).mode)
        return {}
      },
    })
    const emit: Emit = (name, data) => rpc.events.emit(name, data)
    shared.senders.add(emit)

    const controller = new AbortController()
    void (async () => {
      const events = ctx.event.subscribe({
        types: [
          "session.execution.started",
          "session.execution.succeeded",
          "session.execution.failed",
          "session.execution.interrupted",
          "session.text.started",
          "session.text.ended",
          "session.tool.input.started",
          "session.step.ended",
          "session.step.failed",
          "form.created",
          "form.replied",
          "form.cancelled",
        ],
        signal: controller.signal,
      })
      // Handled one at a time, so live messages queue in the order they were written.
      for await (const event of events) {
        const received = Date.now()
        try {
          // Form IDs are unique, so any instance may drop the reading, even with reading since turned off.
          if (event.type === "form.replied" || event.type === "form.cancelled") {
            closeForm(event.data.id)
            continue
          }
          // What follows a message decides its voice (READ-026). Recorded for every session and settled by
          // any instance, before the checks below, so switching sessions mid-step doesn't strand a message.
          const data = event.data
          if (event.type === "session.text.started" || event.type === "session.tool.input.started") {
            const mark = event.type === "session.text.started" ? { text: data.ordinal } : { tool: String(data.name) }
            stepOf(data.assistantMessageID, data.sessionID).marks.set(event.id, mark)
            settle(data.assistantMessageID)
            continue
          }
          if (event.type === "session.step.ended" || event.type === "session.step.failed") {
            const step = shared.steps.get(data.assistantMessageID)
            if (step && event.type === "session.step.ended") step.finish = data.finish
            else if (step) step.closed = true
            settle(data.assistantMessageID)
            continue
          }
          if (event.type !== "session.execution.started" && event.type.startsWith("session.execution.")) {
            closeSession(data.sessionID)
            if (event.type !== "session.execution.succeeded") continue
          }
          const { enabled, mode, interrupt, finishParagraph, openOnly, announceQuestions, sound, secondary } = effective()
          const byModel = interrupt === "both" || interrupt === "model"
          const byUser = interrupt === "both" || interrupt === "user"
          if (!enabled) continue
          const read = (reading: Reading) => (byModel ? cutIn(reading, finishParagraph) : enqueue(reading))
          if (event.type === "form.created") {
            const form = event.data.form
            const question = questionText(form)
            if (!question || shared.closedForms.has(form.id)) continue
            const session = await getSession(form.sessionID)
            const top = session && (await topOf(session))
            if (!top || !owns(top) || shared.seen.has(event.id)) continue
            shared.seen.add(event.id)
            if (shared.seen.size > 500) shared.seen.clear()
            // Answered while the sessions were being looked up: don't cut into the current reading for it.
            if (shared.closedForms.has(form.id)) continue
            shared.openForms.set(form.sessionID, form.id)
            shared.openForms.set(top.id, form.id)
            // Read in every mode, as a new model message (READ-024); a subagent's question, or one in a
            // session that isn't read automatically, is only announced, after the current reading (READ-017, READ-018).
            if (!session.parentID && (!openOnly || openInApp(top.id)))
              read({ text: question, sound, sessionID: top.id, formID: form.id })
            else if (announceQuestions)
              enqueue({ text: announcement(top.title), sound, sessionID: top.id, formID: form.id })
            continue
          }
          if (event.type === "session.text.ended" && mode !== "all") continue
          if (event.type === "session.execution.succeeded" && mode === "all") continue
          const { sessionID } = event.data
          if (openOnly && !openInApp(sessionID)) continue
          if (!(await ownsSession(sessionID))) continue
          if (shared.seen.has(event.id)) continue
          shared.seen.add(event.id)
          if (shared.seen.size > 500) shared.seen.clear()
          if (event.type === "session.execution.started") {
            // A turn starts when you send a prompt.
            if (byUser) {
              stop()
              dropHeld(sessionID)
            }
            continue
          }
          if (event.type === "session.text.ended") {
            // Each text part as it finishes: in-between messages and, last, the final reply in full.
            const text = wholeReply(data.text)
            if (!text) continue
            const reading = { text, sound, sessionID }
            if (secondary && data.assistantMessageID)
              hold(data.assistantMessageID, data.ordinal, received, reading, secondary, read)
            else read(reading)
            continue
          }
          const messages = await ctx.session.context({ sessionID })
          const reply = lastReplyText(messages?.data ?? messages)
          const text = mode === "full" ? wholeReply(reply) : firstParagraph(reply)
          if (text) read({ text, sound, sessionID })
        } catch (err) {
          console.error(`[speak] ${(err as Error).message}`)
        }
      }
    })().catch((err) => {
      if (!controller.signal.aborted) console.error(`[speak] event stream ended: ${err.message}`)
    })

    // Playback lives in the shared state, not this instance, so a reload doesn't cut a reading off (READ-019).
    return () => {
      controller.abort()
      shared.senders.delete(emit)
      void rpc.dispose()
    }
  },
}
