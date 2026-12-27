// App settings, shared by every host in one file (SET-015), and each project's `.speak.jsonc` on top.
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser"

// Resolved on each use, so tests can swap the home directory.
export const settingsPath = () => join(homedir(), ".config/agent-aloud/settings.json")
// Where the OpenCode plugin kept them before SET-015; carried over once, never written (SET-016).
const oldSettingsPath = () => join(homedir(), ".config/opencode/speak.json")

export interface Config {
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
  // Read automatically only for the session on screen (not other tabs, background or API sessions).
  openOnly: boolean
  // Say "<session> has a question." for questions in sessions that aren't read automatically (READ-017).
  announceQuestions: boolean
  // Read a message while it is written, from its second paragraph on (READ-042).
  streaming: boolean
  projects: string[]
  // Its speakers; OpenCode keeps its own in the desktop app (SET-018).
  claudeCode: { replyButton: boolean; answerButton: boolean }
}

// What is read automatically in opted-in projects: the final reply's first paragraph, the whole final
// reply, or every message of the turn as it is written (final one in full).
export type Mode = "first" | "full" | "all"
export const MODES: Mode[] = ["first", "full", "all"]

// What cuts off a reading in progress: a new model message, a prompt you send, either, or nothing (new
// messages then wait in line). Explicit requests (buttons, `/speak again`) always cut in.
export type Interrupt = "both" | "model" | "user" | "never"
export const INTERRUPTS: Interrupt[] = ["both", "model", "user", "never"]

export function defaults(): Config {
  const piperHome = join(homedir(), ".local/share/piper")
  return {
    voice: "en_US-amy-medium",
    piper: join(piperHome, "venv/bin/piper"),
    voicesDir: join(piperHome, "voices"),
    speed: 1.4,
    mode: "all",
    interrupt: "model",
    finishParagraph: false,
    openOnly: true,
    announceQuestions: true,
    streaming: true,
    projects: [],
    claudeCode: { replyButton: true, answerButton: true },
  }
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

// The file exists but doesn't hold settings. Saving would replace what the user has in it, the opted-in
// projects included, so writers refuse with this instead.
export class UnreadableSettings extends Error {}

type Raw = Record<string, unknown>

// The settings in a file as written; undefined when there is no file.
function readRaw(path: string): Raw | undefined {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw new UnreadableSettings(`${path}: ${(err as Error).message}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new UnreadableSettings(`${path}: ${(err as Error).message}`)
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new UnreadableSettings(`${path}: not an object`)
  return raw as Raw
}

// Whole or not at all, as other processes read the file at any time. `create` leaves an existing file alone.
function writeRaw(target: string, raw: object, create = false) {
  mkdirSync(dirname(target), { recursive: true })
  // Through a symlink, as in a dotfiles folder, to the file it names.
  const path = existsSync(target) ? realpathSync(target) : target
  const temporary = `${path}.${process.pid}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(raw, null, 2) + "\n")
    if (existsSync(path)) chmodSync(temporary, statSync(path).mode & 0o777)
    if (!create) renameSync(temporary, path)
    else
      try {
        linkSync(temporary, path)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EEXIST") throw err
        // A file system without hard links.
        writeFileSync(path, readFileSync(temporary), { flag: "wx" })
      }
  } catch (err) {
    if (!create || (err as NodeJS.ErrnoException).code !== "EEXIST") throw err
  } finally {
    rmSync(temporary, { force: true })
  }
}

// The settings file, filled from OpenCode's old one the first time (SET-016).
function loadRaw(): Raw {
  const raw = readRaw(settingsPath())
  if (raw) return raw
  const old = readRaw(oldSettingsPath())
  if (!old) return {}
  writeRaw(settingsPath(), old, true)
  return readRaw(settingsPath()) ?? old
}

export function readConfig(): Config {
  const base = defaults()
  let raw: Raw
  try {
    raw = loadRaw()
  } catch (err) {
    console.error(`[speak] ${(err as Error).message}`)
    return base
  }
  const config = { ...base, ...raw } as Config
  for (const key of ["voice", "piper", "voicesDir"] as const) if (typeof config[key] !== "string") config[key] = base[key]
  if (!SPEEDS.has(config.speed)) config.speed = base.speed
  if (!MODES.includes(config.mode)) config.mode = base.mode
  if (!INTERRUPTS.includes(config.interrupt)) config.interrupt = base.interrupt
  for (const key of ["finishParagraph", "openOnly", "announceQuestions", "streaming"] as const)
    if (typeof config[key] !== "boolean") config[key] = base[key]
  const speakers = raw.claudeCode as Partial<Config["claudeCode"]> | undefined
  config.claudeCode = {
    replyButton: speakers?.replyButton !== false,
    answerButton: speakers?.answerButton !== false,
  }
  if (!Array.isArray(config.projects)) config.projects = base.projects
  if (typeof config.secondaryVoice !== "string" || !config.secondaryVoice) delete config.secondaryVoice
  if (!SPEEDS.has(config.secondarySpeed as number)) delete config.secondarySpeed
  return config
}

// Saves only the keys given, on top of what the file holds now; an undefined value removes its key.
// Throws UnreadableSettings rather than write over a file it can't read.
export function saveConfig(changes: Partial<Config>) {
  writeRaw(settingsPath(), { ...loadRaw(), ...changes })
}

// Opts a project in or out of automatic reading (READ-001).
export function setProject(project: string, on: boolean) {
  const saved = loadRaw().projects
  const others = (Array.isArray(saved) ? saved : []).filter((path) => path !== project)
  saveConfig({ projects: on ? [...others, project] : others })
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
export function projectTemplate(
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
export function setSpeed(speed: number): boolean {
  if (!SPEEDS.has(speed)) return false
  saveConfig({ speed })
  return true
}

export function setMode(mode: string): boolean {
  if (!MODES.includes(mode as Mode)) return false
  saveConfig({ mode: mode as Mode })
  return true
}

export function setInterrupt(interrupt: string): boolean {
  if (!INTERRUPTS.includes(interrupt as Interrupt)) return false
  saveConfig({ interrupt: interrupt as Interrupt })
  return true
}

// `/speak reset` (CTL-013): every app setting back to its default, except the opted-in projects and
// the Piper paths, which are about the machine rather than taste.
export function resetConfig() {
  loadRaw()
  const { projects, piper, voicesDir } = readConfig()
  writeRaw(settingsPath(), { ...defaults(), projects, piper, voicesDir })
}

export function voicePath(voice: string, dir = readConfig().voicesDir): string {
  return join(dir, `${voice}.onnx`)
}

// Piper needs the model and its .json beside it.
export function installed(voice: string, dir = readConfig().voicesDir): boolean {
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
export function appVoice(config: Config): string {
  return installed(config.voice, config.voicesDir) ? config.voice : defaults().voice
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
export function sampleRate(voice: string): number {
  try {
    return JSON.parse(readFileSync(`${voicePath(voice)}.json`, "utf8")).audio.sample_rate ?? 22050
  } catch {
    return 22050
  }
}
