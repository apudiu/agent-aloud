// Reads replies aloud with Piper in opted-in projects: the final reply's first paragraph, all of it, or
// every message as it is written (the `mode` setting). Questions the agent asks are read in every mode.
// Settings, text clean-up and the voice are shared with other hosts (packages/core): the settings file is
// ~/.config/agent-aloud/settings.json, and a daemon plays every reading (ADR 0010).
// `/speak on|off|again|stop|status|speed <preset>|mode first|full|all|init|reset`, and a Speech page in the
// desktop app's Settings.
// The desktop part (src/gui.tsx) adds a session header button that runs `/speak again`, and stops
// playback through the Speak RPC (rpc.ts) while that session's reply is being read.
import { homedir } from "node:os"
import { createClient, type Speaker } from "agent-aloud-core/client"
import { effective as effectiveIn, runCommand, UNREADABLE } from "agent-aloud-core/commands"
import type { PlayerState, Reading, Sound } from "agent-aloud-core/player"
import { VERSION } from "agent-aloud-core/protocol"
import {
  appVoice,
  installed,
  installedVoices,
  readConfig,
  readProject,
  saveConfig,
  secondaryOf,
  setInterrupt,
  setMode,
  setSpeed,
  SPEEDS,
  UnreadableSettings,
} from "agent-aloud-core/settings"
import { announcement, firstParagraph, questionReading, wholeReply, writtenSoFar, type Answer } from "agent-aloud-core/text"
import { Speak } from "./rpc.ts"

// How long a message may wait for its kind before it reads in the primary voice (READ-030).
const HOLD_MS = 3000

// Sends an RPC event (rpc.ts) to the desktop app.
type Emit = (name: "changed" | "reset", data: object) => Promise<void>

// The server loads one plugin instance per location, all in one process: share the voice's client and the
// seen-event set, so a reply is spoken once and a reload keeps the reading (READ-019).
interface Shared {
  speaker?: Speaker & { close?(): void }
  // Core's version that speaker is of.
  speakerVersion?: number
  // The session each desktop window shows, if any, with when the window last reported it.
  windows: Map<string, { ids: string[]; at: number }>
  // The session that got the last prompt while no window was open (READ-044).
  prompted?: string
  // Questions answered or dismissed; their readings are skipped if they haven't started (READ-016).
  closedForms: Set<string>
  // The question set open in each session (the asking one and its top-level one), so a later question
  // read from the desktop app stops when the set is answered.
  openForms: Map<string, string>
  // Steps by assistant message ID, with the messages waiting for their kind (READ-026).
  steps: Map<string, Step>
  holdMs: number
  // Messages read while they are written (READ-042), and those written whole, by writtenKey.
  written: Map<string, Written>
  // Whether each session's last message was read that way, so a change of the mode doesn't read it again.
  streamed: Map<string, boolean>
  // Counts stops and new asked-for readings, so one that waited on a lookup yields to a later one.
  stops: number
  seen: Set<string>
  senders: Set<Emit>
}
const shared: Shared = ((globalThis as any).__agentAloud ??= {})
shared.windows ??= new Map()
shared.closedForms ??= new Set()
shared.openForms ??= new Map()
shared.steps ??= new Map()
shared.holdMs ??= HOLD_MS
shared.written ??= new Map()
shared.streamed ??= new Map()
shared.stops ??= 0
shared.seen ??= new Set()
shared.senders ??= new Set()

// The version before the daemon played inside this process. Reloaded over it, silence it for good (READ-034):
// its instances for other locations may live on, and share this object.
function stopOldPlayer() {
  const old = (globalThis as any).__speakPlugin
  if (!old || old.silenced) return
  old.silenced = true
  clearTimeout(old.gap)
  for (const step of old.steps?.values() ?? []) for (const held of step.held ?? []) clearTimeout(held.timer)
  const player = old.player
  old.queue = []
  // Cleared before killing, so its exit handler starts nothing.
  old.player = old.current = old.gap = undefined
  for (const child of player ?? []) child.kill()
  // It keeps the programs it starts here, right after starting them: end them before they sound.
  Object.defineProperty(old, "player", {
    get: () => undefined,
    set: (children?: { kill(): void }[]) => children?.forEach((child) => child.kill()),
  })
}

// One per server process, made by the first instance and kept through reloads.
// Another version's client may not replace a daemon too old for this one, so an update in place makes a new one.
function speaker(): Speaker {
  if (shared.speaker && shared.speakerVersion !== VERSION) {
    shared.speaker.close?.()
    shared.speaker = undefined
  }
  shared.speakerVersion = VERSION
  return (shared.speaker ??= createClient({
    id: `opencode-${process.pid}-${crypto.randomUUID()}`,
    onState: (state) => send("changed", state),
    // The user pressed Stop in another agent tool (READ-036).
    onStopped: () => {
      shared.stops++
      dropHeld()
    },
    // The desktop app quit; this background service goes on (READ-035). Its windows may not have said so.
    onClosed: () => {
      shared.stops++
      shared.windows.clear()
      dropHeld()
    },
  }))
}

// Windows report every minute; one silent for two is treated as closed (crashed or killed).
const WINDOW_STALE_MS = 120_000

function hasWindow(): boolean {
  const now = Date.now()
  for (const [id, { at }] of shared.windows) if (now - at > WINDOW_STALE_MS) shared.windows.delete(id)
  return shared.windows.size > 0
}

// On screen in the desktop app or, with no window open, as in the terminal, the one last prompted.
function isViewed(sessionID: string): boolean {
  if (!hasWindow()) return shared.prompted === sessionID
  return [...shared.windows.values()].some(({ ids }) => ids.includes(sessionID))
}

// One event is enough: desktop clients receive RPC events from every location.
function send(name: "changed" | "reset", data: object) {
  for (const emit of shared.senders) {
    emit(name, data).catch(() => shared.senders.delete(emit))
    break
  }
}

// `everywhere` is the user's Stop, which also drops messages still held here and in other tools (READ-036).
function stop(everywhere: boolean) {
  shared.stops++
  speaker().stop(everywhere)
  if (everywhere) dropHeld()
}

// Cuts off whatever is playing, at once.
function say(reading: Reading) {
  shared.stops++
  speaker().say(reading)
}

// A question was answered or dismissed: drop its reading, waiting or playing; the rest plays on (READ-016).
function closeForm(formID: string) {
  if (shared.closedForms.size > 200) shared.closedForms.clear()
  shared.closedForms.add(formID)
  for (const [sessionID, id] of shared.openForms) if (id === formID) shared.openForms.delete(sessionID)
  speaker().closeQuestion(formID)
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

// What a step's message is, as far as that is known.
function kindIn(step: Step, ordinal: number): Kind | undefined {
  const tool = toolAfter(step, ordinal)
  if (tool !== undefined) return kindOf({ tool })
  if (step.finish) return kindOf({ finish: step.finish })
  return step.closed ? "final" : undefined
}

// Reads the step's waiting messages in order, as far as their kind is known, and gives an update that is read
// already its voice from the next paragraph on (READ-042).
function settle(messageID: string) {
  const step = shared.steps.get(messageID)
  if (!step) return
  for (const written of shared.written.values()) {
    if (written.messageID !== messageID || !written.reading || !written.isWhole || !written.secondary) continue
    const kind = kindIn(step, written.ordinal)
    if (kind === "update") {
      written.reading.sound = written.secondary
      speaker().enqueue({ ...written.reading, open: false, continues: true })
    }
    if (kind) written.secondary = undefined
  }
  while (step.held.length) {
    const held = step.held[0]!
    const kind = kindIn(step, held.ordinal) ?? (held.expired ? "final" : undefined)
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

// A message in writing or written, shared so that any instance can go on with it.
interface Written {
  sessionID: string
  messageID: string
  // As last sent; none for a message that wasn't read while it was written.
  reading?: Reading
  isWhole: boolean
  ordinal: number
  // For an update; none once its next action has told what it is.
  secondary?: Sound
}
const writtenKey = (messageID: string, ordinal: number) => `${messageID}:${ordinal}`

function setWritten(key: string, written: Written) {
  // Oldest first: another instance may still be about to handle the latest.
  for (const [old, { isWhole }] of shared.written) {
    if (shared.written.size < 200) break
    if (isWhole) shared.written.delete(old)
  }
  shared.written.set(key, written)
}

// Passes on more of a message whose reading began. The daemon ignores it once that reading was stopped.
function continueReading(written: Written, text: string, isWhole: boolean) {
  if (!written.reading || written.isWhole || (!isWhole && text.length <= written.reading.text.length)) return
  if (text.length > written.reading.text.length) written.reading.text = text
  written.isWhole = isWhole
  speaker().enqueue({ ...written.reading, open: !isWhole, continues: true })
}

// No more text comes for these, even if the event that says so was missed.
function endWriting(match: (written: Written) => boolean) {
  for (const written of shared.written.values()) if (match(written)) continueReading(written, "", true)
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
    stopOldPlayer()
    speaker().start()
    const project: string = ctx.location.project?.canonical ?? ctx.location.directory
    // A worktree has its own checkout of .speak.jsonc, so read it from this checkout, not the canonical one.
    const root: string = ctx.location.project?.directory ?? ctx.location.directory

    const effective = () => effectiveIn({ project, root })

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
          await runCommand(String(prompt?.text ?? ""), { project, root }, {
            say: (text, sound, reply) => say({ text, sound, ...(reply ? { sessionID } : {}) }),
            stop: () => stop(true),
            lastReply: async () => {
              const messages = await ctx.session.context({ sessionID })
              return lastReplyText(messages?.data ?? messages)
            },
            // The speaker switches live in the desktop app's stores; it resets them on this event.
            onReset: () => send("reset", {}),
          })
        },
      })
    })

    // A change on the Settings page; one that can't be saved is said, as the page has no place for it (SET-017).
    const saving = (save: (input: unknown) => Promise<object>) => async (input: unknown) => {
      try {
        return await save(input)
      } catch (err) {
        if (!(err instanceof UnreadableSettings)) throw err
        say({ text: UNREADABLE, sound: effective().sound })
        return {}
      }
    }

    const rpc = await ctx.rpc.register(Speak, {
      status: async (): Promise<PlayerState> => speaker().state,
      stop: async () => {
        stop(true)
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
        if (text) say({ text, sound: effective().sound, sessionID, key, questionID: asked ? undefined : formID })
        return {}
      },
      project: async () => readProject(root),
      speed: async () => ({ speed: readConfig().speed, speeds: [...SPEEDS.keys()] }),
      setSpeed: saving(async (input) => {
        setSpeed((input as { speed: number }).speed)
        return {}
      }),
      openSessions: async (input: unknown) => {
        const { window, ids, closed } = input as { window: string; ids: string[]; closed?: boolean }
        // One that shows no session is open all the same.
        if (closed) shared.windows.delete(window)
        else shared.windows.set(window, { ids, at: Date.now() })
        return {}
      },
      // The Speech page's voice rows (SET-010, SET-011): app values, voices checked on the server.
      voices: async () => ({ voices: installedVoices(), voicesDir: readConfig().voicesDir.replace(homedir(), "~") }),
      voice: async () => ({ voice: appVoice(readConfig()) }),
      setVoice: saving(async (input) => {
        const { voice } = input as { voice: string }
        if (installed(voice)) saveConfig({ voice })
        return {}
      }),
      secondaryVoice: async () => {
        const config = readConfig()
        const voice = secondaryOf(appVoice(config), undefined, config.secondaryVoice, config.voicesDir)
        return { secondaryVoice: voice ?? "" }
      },
      setSecondaryVoice: saving(async (input) => {
        const { secondaryVoice } = input as { secondaryVoice: string }
        if (secondaryVoice === "") saveConfig({ secondaryVoice: undefined })
        else if (installed(secondaryVoice)) saveConfig({ secondaryVoice })
        return {}
      }),
      // 0 is "Same as primary" (READ-031, SET-013).
      secondarySpeed: async () => ({ secondarySpeed: readConfig().secondarySpeed ?? 0 }),
      setSecondarySpeed: saving(async (input) => {
        const { secondarySpeed } = input as { secondarySpeed: number }
        if (secondarySpeed === 0) saveConfig({ secondarySpeed: undefined })
        else if (SPEEDS.has(secondarySpeed)) saveConfig({ secondarySpeed })
        return {}
      }),
      openOnly: async () => ({ openOnly: readConfig().openOnly }),
      setOpenOnly: saving(async (input) => {
        saveConfig({ openOnly: (input as { openOnly: boolean }).openOnly === true })
        return {}
      }),
      announceQuestions: async () => ({ announceQuestions: readConfig().announceQuestions }),
      setAnnounceQuestions: saving(async (input) => {
        const announceQuestions = (input as { announceQuestions: boolean }).announceQuestions === true
        saveConfig({ announceQuestions })
        return {}
      }),
      streaming: async () => ({ streaming: readConfig().streaming }),
      setStreaming: saving(async (input) => {
        saveConfig({ streaming: (input as { streaming: boolean }).streaming === true })
        return {}
      }),
      finishParagraph: async () => ({ finishParagraph: readConfig().finishParagraph }),
      setFinishParagraph: saving(async (input) => {
        saveConfig({ finishParagraph: (input as { finishParagraph: boolean }).finishParagraph === true })
        return {}
      }),
      interrupt: async () => ({ interrupt: readConfig().interrupt }),
      setInterrupt: saving(async (input) => {
        setInterrupt((input as { interrupt: string }).interrupt)
        return {}
      }),
      mode: async () => ({ mode: readConfig().mode }),
      setMode: saving(async (input) => {
        setMode((input as { mode: string }).mode)
        return {}
      }),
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
          "session.text.delta",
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
      // This instance's copies of the messages being written.
      const drafts = new Map<string, { sessionID: string; text: string; paragraphs: number }>()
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
          const key = writtenKey(data.assistantMessageID, data.ordinal)
          if (event.type === "session.text.started") drafts.set(key, { sessionID: data.sessionID, text: "", paragraphs: 1 })
          if (event.type === "session.text.delta") {
            // Without its start, the beginning is missing.
            const draft = drafts.get(key)
            if (!draft) continue
            draft.text += data.delta
            // Another paragraph has begun, so the one before it is finished (READ-042).
            const paragraphs = draft.text.split(/\n\s*\n/)
            if (paragraphs.length <= draft.paragraphs || !/[a-z]/i.test(paragraphs.at(-1)!)) continue
            draft.paragraphs = paragraphs.length
            const text = writtenSoFar(draft.text)
            const begun = shared.written.get(key)
            if (begun) continueReading(begun, text, false)
            if (begun || !text) continue
            const { sessionID, assistantMessageID: messageID } = data
            const now = effective()
            if (!now.enabled || now.mode !== "all" || !now.streaming) continue
            if (now.openOnly && !isViewed(sessionID)) continue
            // Another instance may have begun or finished it during the lookup.
            if (!(await ownsSession(sessionID)) || shared.written.has(key)) continue
            // Older messages whose kind isn't known yet go first.
            for (const [id, step] of shared.steps)
              if (step.sessionID === sessionID && step.held.length) {
                for (const held of step.held) held.expired = true
                settle(id)
              }
            endWriting((written) => written.sessionID === sessionID)
            const reading: Reading = { text, sound: now.sound, sessionID, stream: key, open: true }
            setWritten(key, { sessionID, messageID, ordinal: data.ordinal, reading, isWhole: false, secondary: now.secondary })
            if (now.byModel) speaker().cutIn({ ...reading }, now.finishParagraph)
            else speaker().enqueue({ ...reading })
            continue
          }
          if (event.type === "session.text.ended") {
            drafts.delete(key)
            const begun = shared.written.get(key)
            if (begun?.reading) continueReading(begun, wholeReply(data.text), true)
            else setWritten(key, { sessionID: data.sessionID, messageID: data.assistantMessageID, ordinal: data.ordinal, isWhole: true })
            if (shared.streamed.size > 500) shared.streamed.clear()
            if (wholeReply(data.text)) shared.streamed.set(data.sessionID, !!begun?.reading)
            if (begun?.reading) {
              settle(data.assistantMessageID)
              continue
            }
          }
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
            endWriting((written) => written.messageID === data.assistantMessageID)
            settle(data.assistantMessageID)
            continue
          }
          if (event.type !== "session.execution.started" && event.type.startsWith("session.execution.")) {
            endWriting((written) => written.sessionID === data.sessionID)
            closeSession(data.sessionID)
            for (const [key, { sessionID }] of drafts) if (sessionID === data.sessionID) drafts.delete(key)
            if (event.type !== "session.execution.succeeded") continue
          }
          // In a project without reading too: the user has left the session before it. One sent with the app open
          // doesn't count, or it would start to speak in the background once the app quits.
          if (event.type === "session.execution.started" && !hasWindow() && (await ownsSession(data.sessionID)))
            shared.prompted = data.sessionID
          const { enabled, mode, byModel, byUser, finishParagraph, openOnly, announceQuestions, sound, secondary } = effective()
          if (!enabled) continue
          const read = (reading: Reading) => (byModel ? speaker().cutIn(reading, finishParagraph) : speaker().enqueue(reading))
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
            if (!session.parentID && (!openOnly || isViewed(top.id)))
              read({ text: question, sound, sessionID: top.id, questionID: form.id })
            else if (announceQuestions)
              speaker().enqueue({ text: announcement(top.title), sound, sessionID: top.id, questionID: form.id })
            continue
          }
          if (event.type === "session.text.ended" && mode !== "all") continue
          if (event.type === "session.execution.succeeded" && mode === "all") continue
          const { sessionID } = event.data
          if (openOnly && !isViewed(sessionID)) continue
          if (!(await ownsSession(sessionID))) continue
          if (shared.seen.has(event.id)) continue
          shared.seen.add(event.id)
          if (shared.seen.size > 500) shared.seen.clear()
          if (event.type === "session.execution.started") {
            // A turn starts when you send a prompt.
            if (byUser) {
              stop(false)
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
          // Read already, though the mode changed meanwhile.
          if (shared.streamed.get(sessionID)) continue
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

    // The daemon plays, not this instance, so a reload doesn't cut a reading off (READ-019).
    return () => {
      controller.abort()
      shared.senders.delete(emit)
      void rpc.dispose()
    }
  },
}
