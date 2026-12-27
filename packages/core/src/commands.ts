// The settings in effect in a project, and the `/speak` actions (CTL-012), the same on every host.
import { existsSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Sound } from "./player.ts"
import {
  appVoice,
  installed,
  installedVoices,
  PROJECT_FILE,
  projectTemplate,
  readConfig,
  readProject,
  resetConfig,
  saveConfig,
  secondaryOf,
  setInterrupt,
  setMode,
  setProject,
  setSpeed,
  SPEEDS,
  UnreadableSettings,
  type Mode,
} from "./settings.ts"
import { wholeReply } from "./text.ts"

// Said when a setting can't be saved (SET-017).
export const UNREADABLE = "The settings file can't be read, so nothing was saved."

const MODE_NAMES: Record<Mode, string> = {
  first: "Reading the first paragraph of the final reply.",
  full: "Reading the full final reply.",
  all: "Reading every message as it is written.",
}

export interface Place {
  // Names the project in the settings; the main checkout for a worktree.
  project: string
  // Holds `.speak.jsonc`; a worktree has its own.
  root: string
}

// App settings with the project's .speak.jsonc on top.
export function effective({ project, root }: Place) {
  const config = readConfig()
  const file = readProject(root)
  const speed = file.speed ?? config.speed
  const secondarySpeed = file.secondarySpeed ?? config.secondarySpeed
  const voice = file.voice ?? appVoice(config)
  const secondary = secondaryOf(voice, file.secondaryVoice, config.secondaryVoice, config.voicesDir)
  const interrupt = file.interrupt ?? config.interrupt
  return {
    file,
    enabled: file.enabled ?? config.projects.includes(project),
    mode: file.mode ?? config.mode,
    interrupt,
    // What stops a reading (READ-021), taken apart.
    byModel: interrupt === "both" || interrupt === "model",
    byUser: interrupt === "both" || interrupt === "user",
    finishParagraph: file.finishParagraph ?? config.finishParagraph,
    openOnly: config.openOnly,
    announceQuestions: config.announceQuestions,
    streaming: config.streaming,
    sound: { voice, speed } as Sound,
    // Updates' voice (READ-026); undefined reads them in `sound`.
    secondary: secondary ? ({ voice: secondary, speed: secondarySpeed ?? speed } as Sound) : undefined,
    // Picked for updates (READ-031); undefined follows the primary speed.
    secondarySpeed,
  }
}

// Whether Claude Code shows its speakers in a project (SET-018).
export function speakers({ root }: Place) {
  const { claudeCode } = readConfig()
  const file = readProject(root)
  return {
    reply: file.replyButton ?? claudeCode.replyButton,
    answer: file.answerButton ?? claudeCode.answerButton,
  }
}

// What a settings pane shows (CTL-019): the app's values, `""` and 0 meaning "Same as primary".
export function settingsView() {
  const config = readConfig()
  const voice = appVoice(config)
  return {
    mode: config.mode,
    interrupt: config.interrupt,
    finishParagraph: config.finishParagraph,
    voice,
    speed: config.speed,
    secondaryVoice: secondaryOf(voice, undefined, config.secondaryVoice, config.voicesDir) ?? "",
    secondarySpeed: config.secondarySpeed ?? 0,
    openOnly: config.openOnly,
    announceQuestions: config.announceQuestions,
    streaming: config.streaming,
    ...config.claudeCode,
    voices: installedVoices(),
    speeds: [...SPEEDS.keys()],
    voicesDir: config.voicesDir.replace(homedir(), "~"),
  }
}

// Saves one value picked in a pane. One it doesn't know changes nothing.
export function changeSetting(key: string, value: unknown) {
  if (key === "mode") setMode(String(value))
  else if (key === "interrupt") setInterrupt(String(value))
  else if (key === "speed") setSpeed(Number(value))
  else if (key === "secondarySpeed" && value === 0) saveConfig({ secondarySpeed: undefined })
  else if (key === "secondarySpeed" && SPEEDS.has(value as number)) saveConfig({ secondarySpeed: value as number })
  else if (key === "secondaryVoice" && value === "") saveConfig({ secondaryVoice: undefined })
  else if ((key === "voice" || key === "secondaryVoice") && installed(String(value))) saveConfig({ [key]: String(value) })
  else if (typeof value !== "boolean") return
  else if (key === "finishParagraph" || key === "openOnly" || key === "announceQuestions" || key === "streaming") saveConfig({ [key]: value })
  else if (key === "replyButton" || key === "answerButton")
    saveConfig({ claudeCode: { ...readConfig().claudeCode, [key]: value } })
}

export interface CommandHost {
  // Reads at once; `reply` is set for the last reply rather than a confirmation.
  say(text: string, sound: Sound, reply: boolean): void
  // The user's Stop (READ-036).
  stop(): void
  // The last reply's Markdown, empty when there is none.
  lastReply(): string | Promise<string>
  // After `/speak reset`, for settings the host keeps itself.
  onReset?(): void
}

// Runs what the user typed after `/speak`.
export async function runCommand(args: string, place: Place, host: CommandHost): Promise<void> {
  try {
    await run(args.trim().toLowerCase(), place, host)
  } catch (err) {
    if (!(err instanceof UnreadableSettings)) throw err
    host.say(UNREADABLE, effective(place).sound, false)
  }
}

async function run(arg: string, place: Place, host: CommandHost) {
  const now = effective(place)
  // In the sound the action left in effect.
  const speak = (text: string) => host.say(text, effective(place).sound, false)
  // After saving an app setting that the project file still overrides.
  const overridden = (what: string) => `Saved, but this project's speak file keeps ${what}.`
  if (arg === "init") {
    const path = join(place.root, PROJECT_FILE)
    if (existsSync(path)) return speak("This project already has a speak file.")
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
    const text = wholeReply(await host.lastReply())
    host.say(text || "There is no reply to read yet.", now.sound, true)
  } else if (arg === "on" || arg === "off") {
    const on = arg === "on"
    setProject(place.project, on)
    if (now.file.enabled !== undefined && now.file.enabled !== on)
      speak(overridden(`speech ${now.file.enabled ? "on" : "off"}`))
    else speak(`Speech is ${arg} for this project.`)
  } else if (arg === "stop") {
    host.stop()
  } else if (arg === "reset") {
    resetConfig()
    host.onReset?.()
    // `enabled` isn't a setting reset touches, so it doesn't count as overriding one.
    speak(
      Object.keys(now.file).some((key) => key !== "enabled")
        ? "Settings are back to their defaults. This project's speak file still overrides some of them."
        : "Settings are back to their defaults.",
    )
  } else {
    speak(now.enabled ? "Speech is on for this project." : "Speech is off for this project.")
  }
}
