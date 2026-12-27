// Decides what is read for hosts that can only report what happens in a session, such as the Claude Code
// mod, which can't read settings itself. Runs in the daemon. OpenCode's plugin decides for itself.
import { basename } from "node:path"
import { changeSetting, effective, runCommand, UNREADABLE, type Place } from "./commands.ts"
import type { Player, Reading, Sound } from "./player.ts"
import { UnreadableSettings } from "./settings.ts"
import { announcement, firstParagraph, questionReading, wholeReply, writtenSoFar, type Answer } from "./text.ts"

// How long a message may wait for its kind before it reads in the primary voice (READ-030).
const HOLD_MS = 3000

export type SessionEvent =
  // The user is in this session's tab, or sent a prompt from it, at this time (READ-037).
  | { type: "active"; at: number }
  // The user sent a prompt.
  | { type: "prompt" }
  // A finished message of the running turn, as Markdown.
  // `begun`: a daemon said it began reading the message while it was written.
  | { type: "text"; id: string; text: string; begun?: boolean }
  // The message being written, all of it so far (READ-042); `id` names it until its own is known.
  | { type: "writing"; id: string; text: string; begun?: boolean }
  // The agent started a tool; what it wrote before is an update, unless the tool asks the user something.
  // `isNext`: no tool, but the agent's next request, so everything it wrote before is finished.
  | { type: "tool"; asks: boolean; isNext?: boolean }
  // `id` and `answer` are the final reply's; `ok` is false for a turn that failed or was interrupted.
  | { type: "turn-end"; ok: boolean; id?: string; answer: string }
  // The first question of a set; `subagent` when it isn't the session's own agent asking.
  | { type: "question"; id: string; question: string; answers: Answer[]; subagent: boolean }
  | { type: "question-closed"; id: string }
  // A speaker was clicked. An update keeps its voice (READ-028).
  | { type: "read"; id: string; text: string; update: boolean }
  | { type: "read-question"; id: string; question: string; answers: Answer[] }
  | { type: "speak"; args: string; lastReply: string }
  // The user cleared the conversation or went to another one, in the same process (READ-039).
  | { type: "left" }
  // Picked in the settings pane (CTL-019).
  | { type: "set"; key: string; value: unknown }

// Whether an event can start a reading, rather than only stop, drop or settle what is there.
export const makesReading = ({ type }: SessionEvent) =>
  ["text", "writing", "turn-end", "question", "read", "read-question", "speak"].includes(type)

export interface SessionReport {
  // One per host process, which a session's ID isn't: `/clear` starts a new one.
  client: string
  session: Place & { id: string; title?: string }
  event: SessionEvent
}

interface Held {
  // In the primary voice; `secondary` replaces it for an update.
  reading: Reading
  secondary: Sound
  play: (reading: Reading) => void
  timer: ReturnType<typeof setTimeout>
}

// A client's last message read while it was written.
interface Stream {
  // As last passed on.
  reading: Reading
  isWritten: boolean
  // For an update; none once the agent's next action has told what it is.
  secondary?: Sound
}

export interface Sessions {
  handle(report: SessionReport): Promise<void>
  // Messages that wait to be read, so a daemon making way stays for them.
  readonly busy: boolean
  // Whether the client is writing a message whose reading began, even one stopped since.
  isStreaming(client: string): boolean
  // For a daemon making way: whether this is the rest of a message it began. The end of a turn ends the
  // messages of its client here, though what it may start is for the next daemon.
  continues(report: SessionReport): boolean
  // The user's Stop (READ-036).
  dropHeld(): void
  // A host is gone (READ-038).
  dropClient(client: string): void
}

// The question speaker's key for a question's ID.
export const questionKey = (id: string) => `question:${id}`

export function createSessions(player: Player, stopEverywhere: (client: string) => void, holdMs = HOLD_MS): Sessions {
  // Each client's messages whose kind isn't known yet, in order.
  const held = new Map<string, Held[]>()
  const streams = new Map<string, Stream>()
  // The tab last used, of all clients (READ-037). Its time stays when it closes, so an older tab that only
  // reconnects doesn't take its place.
  let current: { client?: string; at: number } = { at: 0 }

  function drop(client: string) {
    for (const { timer } of held.get(client) ?? []) clearTimeout(timer)
    held.delete(client)
  }
  function settle(client: string, update: boolean) {
    const waiting = held.get(client) ?? []
    drop(client)
    for (const { reading, secondary, play } of waiting) play(update ? { ...reading, sound: secondary } : reading)
  }
  function hold(client: string, reading: Reading, secondary: Sound, play: Held["play"]) {
    const waiting = held.get(client) ?? []
    held.set(client, waiting)
    const item: Held = {
      reading,
      secondary,
      play,
      // Older ones have waited longer, so they are gone already or go now, in order.
      timer: setTimeout(() => {
        for (const old of waiting.splice(0, waiting.indexOf(item) + 1)) {
          clearTimeout(old.timer)
          old.play(old.reading)
        }
        if (!waiting.length && held.get(client) === waiting) held.delete(client)
      }, holdMs),
    }
    waiting.push(item)
  }

  const writing = (client: string) => {
    const stream = streams.get(client)
    return stream?.isWritten ? undefined : stream
  }
  // Whether a text is of the message this stream reads. A failed response is asked for again and starts over,
  // so one may be ahead of the other.
  const isSame = ({ reading }: Stream, text: string) =>
    `${text}\n`.startsWith(`${reading.text}\n`) || `${reading.text}\n`.startsWith(`${text}\n`)
  function pass(stream: Stream, text: string, more: { open: boolean; key?: string }) {
    if (text.length > stream.reading.text.length) stream.reading.text = text
    stream.isWritten = !more.open
    player.enqueue({ ...stream.reading, ...more })
  }
  function endStream(client: string) {
    const stream = writing(client)
    if (stream) pass(stream, "", { open: false })
  }

  async function handle({ client, session, event }: SessionReport) {
    // Whatever the settings say now: these were read or held under earlier ones.
    if (event.type === "question-closed") return player.closeQuestion(event.id)
    if (event.type === "active") {
      if (event.at >= current.at) current = { client, at: event.at }
      return
    }
    if (event.type === "left") {
      drop(client)
      return player.dropClient((id) => id === client)
    }
    const now = effective(session)
    const { sound, secondary } = now
    const base = { sessionID: session.id, client }

    // Asked for: at once, whatever is read automatically.
    if (event.type === "speak")
      return runCommand(event.args, session, {
        say: (text, sound, reply) => player.say({ text, sound, client, ...(reply ? { sessionID: session.id } : {}) }),
        stop: () => stopEverywhere(client),
        lastReply: () => event.lastReply,
      })
    if (event.type === "set") {
      try {
        changeSetting(event.key, event.value)
      } catch (err) {
        if (!(err instanceof UnreadableSettings)) throw err
        player.say({ text: UNREADABLE, sound, client })
      }
      return
    }
    if (event.type === "read") {
      const text = wholeReply(event.text)
      if (text) player.say({ ...base, text, key: event.id, sound: (event.update && secondary) || sound })
      return
    }
    if (event.type === "read-question") {
      const text = questionReading(event.question, event.answers)
      if (text) player.say({ ...base, text, sound, key: questionKey(event.id), questionID: event.id })
      return
    }

    // What follows a message decides its voice (READ-026).
    if (event.type === "tool") {
      if (event.isNext) endStream(client)
      const stream = streams.get(client)
      if (stream?.secondary && !event.asks) {
        stream.reading.sound = stream.secondary
        if (stream.isWritten) player.enqueue({ ...stream.reading, open: false })
      }
      if (stream) stream.secondary = undefined
      return settle(client, !event.asks)
    }
    if (event.type === "turn-end") {
      settle(client, false)
      endStream(client)
      const last = streams.get(client)?.reading.text
      streams.delete(client)
      // Read already, though the mode changed meanwhile.
      if (last && wholeReply(event.answer).endsWith(last)) return
    }

    // The rest of a message goes with its beginning, whatever the settings say now.
    if (event.type === "text" || event.type === "writing") {
      const stream = writing(client)
      const isWhole = event.type === "text"
      const text = isWhole ? wholeReply(event.text) : writtenSoFar(event.text)
      if (stream && text && isSame(stream, text)) return pass(stream, text, isWhole ? { open: false, key: event.id } : { open: true })
      // Begun by a daemon that is gone: don't start over.
      if (event.begun || !text) return
      // The response broke off and came out differently. It is read anew, unless the first try was stopped.
      if (stream && !player.reads(stream.reading.stream!)) {
        stream.reading.text = text
        stream.isWritten = isWhole
        return
      }
      endStream(client)
      streams.delete(client)
    }

    if (!now.enabled) return
    const viewed = !now.openOnly || current.client === client
    const read = (reading: Reading) => (now.byModel ? player.cutIn(reading, now.finishParagraph) : player.enqueue(reading))
    if (event.type === "question") {
      const reading = { ...base, sound, key: questionKey(event.id), questionID: event.id }
      const text = viewed && !event.subagent && questionReading(event.question, event.answers)
      if (text) read({ ...reading, text })
      // READ-017, READ-018: only that there is one, after the current reading.
      else if ((!viewed || event.subagent) && now.announceQuestions)
        player.enqueue({ ...reading, text: announcement(session.title || basename(session.project)) })
      return
    }
    if (!viewed) return
    if (event.type === "prompt") {
      if (!now.byUser) return
      player.stop()
      drop(client)
    } else if (event.type === "writing") {
      if (now.mode !== "all" || !now.streaming) return
      // An older message whose kind isn't known yet goes first.
      settle(client, false)
      const stream = { reading: { ...base, text: writtenSoFar(event.text), sound, stream: `${client}:${event.id}`, open: true }, isWritten: false, secondary }
      streams.set(client, stream)
      read({ ...stream.reading })
    } else if (event.type === "text") {
      const text = now.mode === "all" && wholeReply(event.text)
      if (!text) return
      const reading = { ...base, text, sound, key: event.id }
      if (secondary) hold(client, reading, secondary, read)
      else read(reading)
    } else if (event.type === "turn-end" && event.ok && now.mode !== "all") {
      const text = now.mode === "full" ? wholeReply(event.answer) : firstParagraph(event.answer)
      if (text) read({ ...base, text, sound, ...(event.id ? { key: event.id } : {}) })
    }
  }

  return {
    handle,
    get busy() {
      return held.size > 0
    },
    isStreaming: (client) => !!writing(client),
    continues({ client, event }) {
      if (event.type === "turn-end") endStream(client)
      return (event.type === "text" || event.type === "writing") && !!writing(client)
    },
    dropHeld() {
      for (const client of [...held.keys()]) drop(client)
    },
    dropClient(client) {
      drop(client)
      streams.delete(client)
      if (current.client === client) current = { at: current.at }
    },
  }
}

const string = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max
const path = (value: unknown): value is string => string(value, 4096) && value.startsWith("/")

// A report as a host sent it, or undefined when it isn't one.
export function parseReport(raw: any): SessionReport | undefined {
  const { client, session, event } = raw ?? {}
  if (!string(client, 200) || !client || !string(session?.id, 200) || !session.id) return undefined
  if (!path(session.project) || !path(session.root)) return undefined
  if (session.title !== undefined && !string(session.title, 1000)) return undefined
  const known = (extra: SessionEvent): SessionReport => ({
    client,
    session: { id: session.id, project: session.project, root: session.root, title: session.title },
    event: extra,
  })
  const id = string(event?.id, 200) && event.id ? (event.id as string) : undefined
  const text = (value: unknown): value is string => string(value, 1_000_000)
  const answers = (): Answer[] | undefined =>
    Array.isArray(event.answers) && event.answers.length <= 100
      ? event.answers.map((answer: any) => ({
          label: String(answer?.label ?? "").slice(0, 10_000),
          description: string(answer?.description, 10_000) ? answer.description : undefined,
        }))
      : undefined
  switch (event?.type) {
    case "active":
      // A time to come would keep every other tab from becoming the current one.
      return Number.isFinite(event.at) ? known({ type: "active", at: Math.min(event.at, Date.now()) }) : undefined
    case "left":
      return known({ type: "left" })
    case "set":
      return string(event.key, 100) ? known({ type: "set", key: event.key, value: event.value }) : undefined
    case "prompt":
      return known({ type: "prompt" })
    case "text":
    case "writing":
      return id && text(event.text)
        ? known({ type: event.type, id, text: event.text, begun: event.begun === true })
        : undefined
    case "tool":
      return known({ type: "tool", asks: event.asks === true, isNext: event.isNext === true })
    case "turn-end":
      return text(event.answer) ? known({ type: "turn-end", ok: event.ok === true, id, answer: event.answer }) : undefined
    case "question":
    case "read-question": {
      const list = answers()
      if (!id || !list || !text(event.question)) return undefined
      const asked = { id, question: event.question, answers: list }
      return known(
        event.type === "question"
          ? { type: "question", ...asked, subagent: event.subagent === true }
          : { type: "read-question", ...asked },
      )
    }
    case "question-closed":
      return id ? known({ type: "question-closed", id }) : undefined
    case "read":
      return id && text(event.text) ? known({ type: "read", id, text: event.text, update: event.update === true }) : undefined
    case "speak":
      return string(event.args, 1000) && text(event.lastReply)
        ? known({ type: "speak", args: event.args, lastReply: event.lastReply })
        : undefined
  }
  return undefined
}
