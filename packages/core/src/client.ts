// A host's side of the speech daemon: starts it when needed and sends it readings in order.
import { spawn } from "node:child_process"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { PlayerState, Reading } from "./player.ts"
import {
  ensureDir,
  HEARTBEAT_MS,
  log,
  ours,
  PROTOCOL,
  socketPath,
  speechDir,
  VERSION,
  type DaemonEvent,
  type Hello,
  type Play,
  type Stop,
} from "./protocol.ts"

// What a host can do with the voice. Calls return at once and take effect in the order they were made.
export interface Speaker {
  readonly state: PlayerState
  // Has the daemon running before the first reading.
  start(): void
  say(reading: Reading): void
  enqueue(reading: Reading): void
  cutIn(reading: Reading, finish: boolean): void
  // `dropHeld`: the user's Stop, which also reaches messages other hosts hold (READ-036).
  stop(dropHeld: boolean): void
  closeQuestion(questionID: string): void
}

export interface ClientOptions {
  // One per host process, the same across its plugin's reloads.
  id: string
  onState(state: PlayerState): void
  // The user's Stop in another host: drop what this one holds.
  onStopped(): void
  // The app this host belongs to has closed, though its process goes on (presence.ts).
  onClosed?(): void
  dir?: string
  // Runs daemon.ts; a Bun, or a program built with one.
  bun?: string
  // What the daemon and its programs run with; the host's own environment unless given.
  env?: NodeJS.ProcessEnv
}

const START_MS = 3000
const POLL_MS = 50
const RESPAWN_MS = 500
const REQUEST_MS = 2000
const RECONNECT_MS = 2000

type Item =
  // `drops`: the count of dropped plays when it was made, to tell one stopped while it was being sent.
  | { path: "/play"; body: Play; tries: number; drops: number }
  | { path: "/stop"; body: Stop }
  | { path: "/close-question"; body: { id: string } }

export function createClient(options: ClientOptions): Speaker & { close(): void } {
  const { id, onState, onStopped, onClosed, dir = speechDir(), bun = process.execPath, env = process.env } = options
  const unix = socketPath(dir)
  let state: PlayerState = { speaking: false }
  let queue: Item[] = []
  let pumping = false
  // Set while waiting for a daemon: nothing is being sent then.
  let connecting: Promise<boolean> | undefined
  // Its daemon makes way for a newer one: listen on, but send readings to the next.
  let draining = false
  let drops = 0
  const closedQuestions = new Set<string>()
  // The open event stream; while there is one, the daemon is there and knows this client.
  let stream: AbortController | undefined
  let reconnect: ReturnType<typeof setInterval> | undefined
  let stopping: Promise<unknown> = Promise.resolve()
  let closed = false

  const setState = (next: PlayerState) => {
    if (!next.speaking && !state.speaking) return
    state = next
    onState(next)
  }

  const request = async (path: string, body?: object) => {
    if (!ours(dir)) throw Object.assign(new Error(`${dir} is missing or not this user's`), { code: "ENOENT" })
    return fetch(`http://speech${path}`, {
      unix,
      signal: AbortSignal.timeout(REQUEST_MS),
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    } as RequestInit)
  }

  // Every way a stream ends comes here, once per stream.
  function lost(controller: AbortController | undefined) {
    if (!controller || stream !== controller) return
    stream = undefined
    draining = false
    controller.abort()
    // Nothing is known to play any more; the next daemon says otherwise.
    setState({ speaking: false })
    if (closed) return
    // Another host may start the next daemon: join it, so the buttons show its readings. Never starts one.
    clearInterval(reconnect)
    reconnect = setInterval(() => {
      if (!connecting && !stream) void connect(false)
    }, RECONNECT_MS)
    reconnect.unref?.()
  }

  function spawnDaemon() {
    ensureDir(dir)
    // Of several starters one gets the lock, and it is held as long as the daemon lives. The flags and the
    // directory keep Bun from running a project's bunfig.toml or loading its .env.
    const daemon = [bun, "--no-env-file", "--config=/dev/null", fileURLToPath(new URL("./daemon.ts", import.meta.url)), dir]
    const child = spawn("setsid", ["-f", "flock", "-n", "-o", join(dir, "lock"), ...daemon], {
      cwd: dir,
      stdio: "ignore",
      env: { ...env, BUN_BE_BUN: "1" },
    })
    child.on("error", (err) => log(dir, `[client] can't start the daemon: ${err.message}`))
  }

  // Opens the event stream; true once the daemon's first line is in.
  async function listen(): Promise<boolean> {
    const controller = new AbortController()
    let watchdog = setTimeout(() => controller.abort(), REQUEST_MS)
    let reader: ReadableStreamDefaultReader<Uint8Array>
    let first: Uint8Array
    try {
      const response = await fetch(`http://speech/events?client=${encodeURIComponent(id)}`, {
        unix,
        signal: controller.signal,
        // Bun's own limit on a request, which this one outlives.
        timeout: false,
      } as RequestInit)
      if (!response.ok || !response.body) throw new Error(`status ${response.status}`)
      reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
      const chunk = await reader.read()
      if (chunk.done) throw new Error("no first line")
      first = chunk.value
    } catch {
      clearTimeout(watchdog)
      controller.abort()
      return false
    }
    if (closed) {
      clearTimeout(watchdog)
      controller.abort()
      return false
    }
    stream = controller
    draining = false
    clearInterval(reconnect)
    void (async () => {
      const decoder = new TextDecoder()
      let rest = ""
      const take = (chunk: Uint8Array) => {
        clearTimeout(watchdog)
        // Heartbeats stopped: the daemon hangs.
        watchdog = setTimeout(() => controller.abort(), HEARTBEAT_MS * 2.5)
        const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n")
        rest = lines.pop()!
        for (const line of lines) {
          const event = JSON.parse(line) as DaemonEvent
          if (event.state) setState(event.state)
          if (event.stopped && event.stopped !== id) {
            dropPlays()
            onStopped()
          }
          if (event.closed && id.startsWith(event.closed)) {
            dropPlays()
            onClosed?.()
          }
        }
      }
      try {
        take(first)
        for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) take(chunk.value)
      } catch (err) {
        if (!closed) log(dir, `[client] event stream: ${(err as Error).message}`)
      }
      clearTimeout(watchdog)
      lost(controller)
    })()
    return true
  }

  // Finds the daemon, replacing an older one and starting one if asked.
  function connect(start: boolean): Promise<boolean> {
    if (stream && (!draining || !start)) return Promise.resolve(true)
    if (connecting) return connecting.then((ok) => ok || (start ? connect(true) : false))
    const attempt = async () => {
      let deadline = Date.now() + START_MS
      let spawned = 0
      while (!closed && Date.now() < deadline) {
        let hello: Hello | undefined
        try {
          hello = (await (await request("/hello")).json()) as Hello
        } catch {}
        if (hello && hello.protocol === PROTOCOL && (hello.draining || hello.version < VERSION)) {
          // It finishes what it is reading first, however long that takes. Listen meanwhile: to show that
          // reading, and to hear the user's Stop.
          if (!stream) await listen()
          drain()
          if (!start) return draining
          if (!hello.draining) await request("/quit", { version: VERSION }).catch(() => {})
          deadline = Date.now() + START_MS
        } else if (hello && hello.version < VERSION) {
          if (!start) return false
          await request("/quit", { version: VERSION }).catch(() => {})
          deadline = Date.now() + START_MS
        } else if (hello && hello.protocol !== PROTOCOL) {
          log(dir, `[client] the daemon speaks protocol ${hello.protocol}, not ${PROTOCOL}: update this host`)
          return false
        } else if (hello) {
          // A stream still open here is the last daemon's, about to end.
          if (!stream && (await listen())) return true
        } else if (!start) return false
        else if (Date.now() - spawned > RESPAWN_MS) {
          spawned = Date.now()
          try {
            spawnDaemon()
          } catch (err) {
            log(dir, `[client] ${(err as Error).message}`)
            return false
          }
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      }
      if (!closed) log(dir, "[client] the daemon doesn't answer")
      return false
    }
    const running = attempt().finally(() => (connecting = undefined))
    connecting = running
    return running
  }

  // The queue waits for the next daemon, while the one that makes way may still read a message and wait for the
  // rest of it (READ-042). The next one ignores what comes twice.
  const passOn = ({ body }: Extract<Item, { path: "/play" }>) => {
    if (body.reading.continues) void request("/play", body).catch(() => {})
  }
  function drain() {
    const known = draining
    draining = !!stream
    if (draining && !known) for (const item of queue) if (item.path === "/play") passOn(item)
  }

  // Sends the queue one request at a time, so nothing overtakes.
  async function pump() {
    if (pumping) return
    pumping = true
    try {
      while (queue.length && !closed) {
        const item = queue[0]!
        if (item.path === "/play" && (!stream || draining)) {
          const ok = await connect(true)
          // Stopped, or its question answered, while the daemon started.
          if (queue[0] !== item) continue
          if (!ok) {
            queue.shift()
            continue
          }
        }
        await stopping
        if (queue[0] !== item) continue
        queue.shift()
        await deliver(item)
      }
    } finally {
      pumping = false
    }
  }

  async function deliver(item: Item) {
    try {
      const { status } = await request(item.path, item.body)
      if (item.path !== "/play" || status < 300) return
      // 503: it is making way for a newer one, and didn't take the reading.
      if (status === 503) {
        drain()
        retry(item)
      } else log(dir, `[client] ${item.path} refused: ${status}`)
    } catch (err) {
      if (item.path !== "/play") return
      const code = (err as { code?: string }).code
      // Nobody listened, so it can't have been read: once more with a new daemon.
      if ((code === "ConnectionRefused" || code === "FailedToOpenSocket" || code === "ENOENT") && item.tries++ < 1) {
        lost(stream)
        retry(item)
      } else log(dir, `[client] ${item.path} failed: ${code ?? (err as Error).message}`)
    }
  }

  // Back in front, unless it was stopped or its question answered while it was being sent.
  function retry(item: Extract<Item, { path: "/play" }>) {
    const { questionID } = item.body.reading
    if (item.drops === drops && !(questionID && closedQuestions.has(questionID))) queue.unshift(item)
  }

  const add = (item: Item) => {
    if (closed) return
    queue.push(item)
    void pump()
  }
  const play = (how: Play["how"], reading: Reading, finish?: boolean) => {
    const item = { path: "/play" as const, tries: 0, drops, body: { client: id, how, finish, reading } }
    if (draining) passOn(item)
    add(item)
  }
  const dropPlays = () => {
    drops++
    queue = queue.filter((item) => item.path !== "/play")
  }

  return {
    get state() {
      return state
    },
    start: () => void connect(true),
    say: (reading) => play("say", reading),
    enqueue: (reading) => play("enqueue", reading),
    cutIn: (reading, finish) => play("cutIn", reading, finish),
    stop(dropHeld) {
      dropPlays()
      const item: Item = { path: "/stop", body: { client: id, dropHeld } }
      // While a daemon is awaited no play is under way, so there is none to wait for; an old daemon still
      // reading must hear this now.
      if (connecting) stopping = deliver(item)
      else add(item)
    },
    closeQuestion(questionID) {
      if (closedQuestions.size > 200) closedQuestions.clear()
      closedQuestions.add(questionID)
      queue = queue.filter((item) => item.path !== "/play" || item.body.reading.questionID !== questionID)
      add({ path: "/close-question", body: { id: questionID } })
    },
    close() {
      closed = true
      queue = []
      clearInterval(reconnect)
      stream?.abort()
    },
  }
}
