// Talks to the speech daemon (ADR 0010) for a module that has neither Node nor core's files. Everything
// here runs behind the hooks that call it: a slow or missing daemon must not hold up Claude Code.
import type { EngineInterface } from 'claude-code'

import type { Settings } from '../types'

// Core's VERSION and PROTOCOL (packages/core/src/protocol.ts); core's mod.test.ts keeps them the same.
export const VERSION = 8
export const PROTOCOL = 1

const TIMEOUT_MS = 2000
// A stream may last 10 minutes; the next one opens before that, so the daemon never sees this host leave.
const STREAM_MS = 600_000
const RENEW_MS = 540_000
const START_AGAIN_MS = 1000
const GIVE_UP_MS = 8000
const SETTINGS_WAIT_MS = 3000
const TRY_AGAIN_MS = 30_000

export interface Answer {
  label: string
  description?: string
}

// What core's session.ts takes as `event`.
export type SessionEvent =
  | { type: 'active'; at: number }
  | { type: 'prompt' }
  | { type: 'text'; id: string; text: string }
  // The message being written, all of it so far (READ-042); `id` names it until its own is known.
  | { type: 'writing'; id: string; text: string }
  | { type: 'tool'; asks: boolean; isNext?: boolean }
  | { type: 'turn-end'; ok: boolean; id?: string; answer: string }
  | { type: 'question'; id: string; question: string; answers: Answer[]; subagent: boolean }
  | { type: 'question-closed'; id: string }
  | { type: 'read'; id: string; text: string; update: boolean }
  | { type: 'read-question'; id: string; question: string; answers: Answer[] }
  | { type: 'speak'; args: string; lastReply: string }
  | { type: 'left' }
  | { type: 'set'; key: string; value: string | number | boolean }

export class NoBun extends Error {}

// Prints the daemon's directory, made if missing, when only this user can use it.
const PLACE = `
uid=$(id -u)
if [ -d "/run/user/$uid" ]; then dir=/run/user/$uid/agent-aloud; else dir=/tmp/agent-aloud-$uid; fi
mkdir -m 700 "$dir" 2>/dev/null
[ "$(stat -c '%u %a %F' "$dir")" = "$uid 700 directory" ] && printf %s "$dir"`

// Without the redirects the call would wait for the daemon to end. The lock lets only one start.
const START = `
bun=$(command -v bun) || bun=$HOME/.bun/bin/bun
[ -x "$bun" ] || exit 3
cd "$2" && setsid -f flock -n -o "$2/lock" "$bun" --no-env-file --config=/dev/null "$1" "$2" >/dev/null 2>&1 </dev/null`

let client = ''
let pid = ''
let daemon = ''
let dir = ''
// A prompt given on the command line comes before the directory is known, and waits for it.
let onLocated = () => {}
const located = new Promise<void>((resolve) => (onLocated = resolve))
let title: string | undefined
let queue: Promise<unknown> = Promise.resolve()
let connected = false
// The daemon there finishes its reading before a newer one takes over.
let draining = false
// When the user last used this tab (READ-037), told to every new daemon first.
let usedAt = 0
let onAnswer: (speakers: { reply: boolean; answer: boolean }) => Promise<void> = async () => {}
// Counts the user's stops, so readings asked for before one aren't sent after it.
let stops = 0
// The message a daemon said it reads while it is written, as last sent. A daemon started since mustn't start over.
let begun = ''
const places = new Map<string, { project: string; root: string }>()

export const setTitle = (value: string | undefined) => {
  title = value
}

function debug($: EngineInterface, what: string, err: unknown) {
  $.ui.log(`${what}: ${(err as Error)?.message ?? err}`, { to: 'debug' })
}

type Sent = { status: number; text: string } | 'nobody' | 'late'

async function call($: EngineInterface, path: string, body?: object): Promise<Sent> {
  try {
    const init = body ? { method: 'POST', body: JSON.stringify(body) } : {}
    return await $.http.fetch(`http://daemon${path}`, { ...init, socketPath: `${dir}/speech.sock`, timeoutMs: TIMEOUT_MS })
  } catch (err) {
    // The error has no code. Anything but a refused connection, a broken one included, may have arrived, so it
    // isn't sent again.
    return /ENOENT|ECONNREFUSED/.test(String((err as Error)?.message)) ? 'nobody' : 'late'
  }
}

// Waits until a daemon this version can use takes requests, starting or replacing one if needed.
async function connect($: EngineInterface): Promise<boolean> {
  let started = 0
  for (let end = Date.now() + GIVE_UP_MS; Date.now() < end; ) {
    const answer = await call($, '/hello')
    if (typeof answer === 'object') {
      const hello = JSON.parse(answer.text) as { protocol: number; version: number; draining: boolean }
      draining = hello.draining
      if (hello.protocol > PROTOCOL) return false
      if (!hello.draining && hello.version >= VERSION) return true
      if (!hello.draining) await call($, '/quit', { version: VERSION })
      // It finishes what it reads first, however long that is.
      end = Date.now() + GIVE_UP_MS
    } else if (answer === 'nobody' && Date.now() - started > START_AGAIN_MS) {
      started = Date.now()
      const { exitCode } = await $.process.run(['sh', '-c', START, 'sh', daemon, dir])
      if (exitCode === 3) throw new NoBun('Bun is not installed')
    }
    await $.clock.sleep(100)
  }
  return false
}

// Connects if needed. A new daemon knows no current tab, so it hears of this one before anything else.
async function ready($: EngineInterface): Promise<boolean> {
  if (connected) return true
  await located
  if (!(await connect($))) return false
  if (usedAt) await call($, '/session', { client, session: await place($), event: { type: 'active', at: usedAt } })
  return (connected = true)
}

// The project as OpenCode names it: the main checkout for the opt-in, this one for .speak.jsonc.
async function place($: EngineInterface) {
  const folder = await $.session.root()
  let found = places.get(folder)
  if (!found) {
    const copy = await $.vcs.detect({ path: folder }).catch(() => null)
    const root = copy?.root ?? folder
    found = { root, project: copy?.mainRoot ?? root }
    places.set(folder, found)
  }
  return { ...found, id: await $.session.id(), title }
}

// What the user's Stop takes back. Settings and `/speak on` go through.
function isReading(event: SessionEvent) {
  if (event.type === 'speak') return event.args === 'again'
  return ['text', 'writing', 'turn-end', 'question', 'read', 'read-question'].includes(event.type)
}

const isBegun = (event: SessionEvent) =>
  (event.type === 'text' || event.type === 'writing') && !!begun && event.text.trim().startsWith(begun)

// What waits in the queue, in order.
const queued: { event: SessionEvent; session: Promise<object> }[] = []

// The queue waits for the next daemon, but the reading to stop is this one's, and so is the rest of a message it
// reads. The next hears it too, in turn, and ignores what it needn't know.
function passOn($: EngineInterface, { event, session }: (typeof queued)[number]) {
  if (['prompt', 'left', 'question-closed', 'turn-end'].includes(event.type) || isBegun(event))
    void session.then((session) => call($, '/session', { client, session, event })).catch(() => {})
}

// Sends what happened, one at a time and in order.
export function report($: EngineInterface, event: SessionEvent): Promise<unknown> {
  const asked = stops
  // Now, not when its turn comes: `/clear` may have changed the session by then.
  const session = place($)
  session.catch(() => {})
  if (event.type === 'active') usedAt = event.at
  const item = { event, session }
  if (draining) passOn($, item)
  queued.push(item)
  queue = queue
    .then(async () => {
      queued.shift()
      // No daemon to read along; the whole message comes later.
      if (event.type === 'writing' && !connected) return
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!(await ready($))) return
        const isStopped = asked !== stops && isReading(event)
        // The end of a turn also ends its messages, so it goes on, but starts nothing.
        if (isStopped && event.type !== 'turn-end') return
        const wasBegun = isBegun(event)
        const body = { ...event, ...(wasBegun && { begun: true }), ...(isStopped && { ok: false }) }
        const sent = await call($, '/session', { client, session: await session, event: body })
        if (typeof sent === 'object' && sent.status === 200) {
          const answer = JSON.parse(sent.text) as { reply: boolean; answer: boolean; begun?: boolean }
          if (event.type === 'writing') begun = answer.begun || wasBegun ? event.text.trim() : ''
          else if (event.type === 'text') begun = ''
          return await onAnswer(answer)
        }
        if (sent === 'late' || (typeof sent === 'object' && sent.status !== 503)) return
        connected = false
        if (typeof sent === 'object' && !draining) {
          draining = true
          for (const item of queued) passOn($, item)
        }
      }
    })
    .catch((err) => debug($, 'report', err))
  return queue
}

// The settings as the daemon has them now; undefined when it can't be reached.
export async function readSettings($: EngineInterface): Promise<Settings | undefined> {
  if (!dir) return undefined
  let answer = await call($, '/settings')
  if (answer === 'nobody') {
    await Promise.race([ready($), $.clock.sleep(SETTINGS_WAIT_MS)]).catch(() => {})
    answer = await call($, '/settings')
  }
  return typeof answer === 'object' && answer.status === 200 ? (JSON.parse(answer.text) as Settings) : undefined
}

// The user's Stop: ahead of everything that waits, here and in every host (READ-036).
export function stop($: EngineInterface) {
  stops++
  if (dir) void call($, '/stop', { client, dropHeld: true })
}

// Follows one event stream to its end. The daemon also takes it as the sign that this process is there.
async function follow($: EngineInterface, onState: (key: string) => Promise<void>) {
  let rest = ''
  const url = `http://daemon/events?client=${client}&pid=${pid}`
  for await (const piece of $.http.stream(url, { socketPath: `${dir}/speech.sock`, timeoutMs: STREAM_MS })) {
    const lines = (rest + (piece.text ?? '')).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const { state, stopped } = JSON.parse(line) as { state?: { speaking: boolean; key?: string }; stopped?: string }
      // The user pressed Stop in another tab or tool (READ-036).
      if (stopped && stopped !== client) stops++
      if (state) await onState((state.speaking && state.key) || '')
    }
  }
}

interface Listener {
  // When the user last used this tab, from before a reload.
  usedAt: number
  // The key of the speaker that plays, or ''.
  onState(key: string): Promise<void>
  onSpeakers: typeof onAnswer
  onNoBun(): void
}

// Stays connected for the life of this copy of the module.
export async function start($: EngineInterface, listener: Listener) {
  onAnswer = listener.onSpeakers
  usedAt ||= listener.usedAt
  let toldNoBun = false
  for (;;) {
    let wait = TRY_AGAIN_MS
    try {
      if (!dir) await locate($)
      if (await ready($)) {
        const stream = follow($, listener.onState)
          .catch((err) => debug($, 'stream', err))
          .then(() => 'ended')
        // Before its time is up the next one opens; the daemon hears from both until then.
        if ((await Promise.race([stream, $.clock.sleep(RENEW_MS)])) === 'ended') connected = false
        wait = 100
      }
    } catch (err) {
      debug($, 'connect', err)
      if (err instanceof NoBun && !toldNoBun) {
        toldNoBun = true
        listener.onNoBun()
      }
    }
    await $.clock.sleep(wait)
  }
}

async function locate($: EngineInterface) {
  const env = await $.process.hookEnv()
  pid = env.CLAUDE_PID ?? ''
  client = `claude-code-${pid}`
  daemon = `${env.CLAUDE_PLUGIN_ROOT}/dist/daemon.ts.js`
  dir = (await $.process.run(['sh', '-c', PLACE])).stdout
  if (!dir) throw new Error('the speech directory belongs to someone else')
  onLocated()
}
