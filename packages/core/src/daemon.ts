// The speech daemon: one player for every host and session (ADR 0010). Started by client.ts as
// `bun daemon.ts <directory>` under a lock on that directory, so it is the only one there.
import { existsSync, readFileSync, rmSync } from "node:fs"
import { createPlayer, type Reading } from "./player.ts"
import {
  ensureDir,
  HEARTBEAT_MS,
  log,
  PROTOCOL,
  socketPath,
  speechDir,
  VERSION,
  voiceLockPath,
  type DaemonEvent,
  type Hello,
  type How,
} from "./protocol.ts"
import { settingsView, speakers } from "./commands.ts"
import { createSessions, makesReading, parseReport } from "./session.ts"
import { SPEEDS } from "./settings.ts"

// A host whose stream has been gone this long is closed; a reloading one is back sooner (READ-019, READ-035).
const CLIENT_GONE_MS = 5000
const GONE_CHECK_MS = 50
const IDLE_EXIT_MS = 10 * 60_000

const dir = process.argv[2] ?? speechDir()
// Set to run this file with a host's own binary; not meant for the programs the daemon starts.
delete process.env.BUN_BE_BUN
// pw-play finds PipeWire through it, and the host that happened to start the daemon may lack it.
const runtime = `/run/user/${process.getuid!()}`
if (!process.env.XDG_RUNTIME_DIR && existsSync(runtime)) process.env.XDG_RUNTIME_DIR = runtime
ensureDir(dir)
console.error = (message: unknown) => log(dir, String(message))
for (const event of ["uncaughtException", "unhandledRejection"] as const)
  process.on(event, (err: unknown) => log(dir, `[daemon] ${(err as Error)?.stack ?? err}`))

interface Stream {
  client: string
  send(event: DaemonEvent): void
}
const streams = new Set<Stream>()
const gone = new Map<string, ReturnType<typeof setTimeout>>()
let draining = false
let idleSince = Date.now()

const broadcast = (event: DaemonEvent) => {
  for (const stream of streams) stream.send(event)
}
const player = createPlayer(
  (state) => {
    broadcast({ state })
    // After the player has settled: a reading that just ended may be followed by the next.
    queueMicrotask(exitIfDrained)
  },
  { voiceLock: voiceLockPath() },
)

// `dropHeld`: the user's Stop, which also drops what hosts and sessions still hold (READ-036).
function stop(client: string, dropHeld: boolean) {
  player.stop()
  if (dropHeld) {
    sessions.dropHeld()
    broadcast({ stopped: client })
  }
  exitIfDrained()
}
const sessions = createSessions(player, (client) => stop(client, true))
const busy = () => player.busy || sessions.busy

// The socket stays: the next daemon removes it, and by now it could be that one's already.
function exit() {
  draining = true
  player.shutdown()
  process.exit(0)
}
function exitIfDrained() {
  // Later than the answer to the request that led here.
  if (draining && !busy()) setTimeout(() => !busy() && exit(), 20)
}

const text = (value: unknown, max: number): value is string => typeof value === "string" && !!value && value.length <= max

// The reading a host sent, with known fields only; undefined when it isn't one.
function parseReading(raw: any, client: string): Reading | undefined {
  const { voice, speed } = raw?.sound ?? {}
  if (!text(raw?.text, 1_000_000) || !text(voice, 200) || /[\\/]/.test(voice) || !SPEEDS.has(speed)) return undefined
  const reading: Reading = { text: raw.text, sound: { voice, speed }, client }
  for (const key of ["sessionID", "key", "questionID"] as const) {
    if (raw[key] === undefined) continue
    if (!text(raw[key], 10_000)) return undefined
    reading[key] = raw[key]
  }
  if (raw.stream !== undefined) {
    if (!text(raw.stream, 200)) return undefined
    Object.assign(reading, { stream: raw.stream, open: raw.open === true, continues: raw.continues === true })
  }
  return reading
}

// Whether a process runs; one that ended but wasn't collected by its parent doesn't.
function running(pid: number): boolean {
  try {
    return !/^\d+ \(.*\) [ZX]/s.test(readFileSync(`/proc/${pid}/stat`, "utf8"))
  } catch {
    return false
  }
}

// Drops a host's readings once its process has ended, or it has been away too long.
function awaitReturn(client: string, pid?: number) {
  const since = Date.now()
  const check = () => {
    if (Date.now() - since < CLIENT_GONE_MS && (!pid || running(pid)))
      return void gone.set(client, setTimeout(check, pid ? GONE_CHECK_MS : CLIENT_GONE_MS))
    gone.delete(client)
    sessions.dropClient(client)
    player.dropClient((id) => id === client)
    exitIfDrained()
  }
  clearTimeout(gone.get(client))
  check()
}

// `pid`: the host's process, so its end is noticed at once (READ-038).
// `clients`: this is an app's presence, not a host's stream; when it goes, so do the readings of the clients
// whose IDs start so, though the process they come from may live on.
function events(client: string, clients?: string, pid?: number): Response {
  clearTimeout(gone.get(client))
  gone.delete(client)
  const encoder = new TextEncoder()
  let stream: Stream
  let beat: ReturnType<typeof setInterval>
  const close = () => {
    clearInterval(beat)
    if (!streams.delete(stream)) return
    idleSince = Date.now()
    if ([...streams].some((other) => other.client === client)) return
    if (clients) {
      // An app hands its connection over when it reloads, so a lost one means it is gone: no waiting.
      broadcast({ closed: clients })
      player.dropClient((id) => id.startsWith(clients))
      return
    }
    awaitReturn(client, pid)
  }
  const body = new ReadableStream({
    start(controller) {
      stream = {
        client,
        send(event) {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
          } catch {
            close()
          }
        },
      }
      streams.add(stream)
      // First line at once: the response's headers wait for it.
      stream.send({ state: player.state })
      beat = setInterval(() => stream.send({}), HEARTBEAT_MS)
    },
    cancel: () => close(),
  })
  return new Response(body)
}

const refuse = (status: number) => new Response(null, { status })

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (request.method === "GET") {
    if (url.pathname === "/settings") return Response.json(settingsView())
    if (url.pathname === "/hello") return Response.json({ protocol: PROTOCOL, version: VERSION, draining } satisfies Hello)
    const client = url.searchParams.get("client")
    const clients = url.searchParams.get("clients") ?? undefined
    const pid = Number(url.searchParams.get("pid")) || undefined
    if (url.pathname === "/events" && text(client, 200)) return events(client, clients, pid)
    return refuse(404)
  }
  let body: any
  try {
    body = await request.json()
  } catch {
    return refuse(400)
  }
  switch (url.pathname) {
    case "/play": {
      // The rest of a message it is reading still belongs here (READ-042).
      if (draining && !player.knows(body?.reading?.stream)) return refuse(503)
      if (!text(body?.client, 200)) return refuse(400)
      const reading = parseReading(body.reading, body.client)
      const how: How = body.how
      if (!reading || !["say", "enqueue", "cutIn"].includes(how)) return refuse(400)
      if (how === "cutIn") player.cutIn(reading, body.finish === true)
      else player[how](reading)
      return refuse(204)
    }
    case "/stop":
      if (!text(body?.client, 200)) return refuse(400)
      stop(body.client, body.dropHeld === true)
      return refuse(204)
    case "/session": {
      const report = parseReport(body)
      if (!report) return refuse(400)
      // What stops a reading works to the end; new ones are for the next daemon.
      if (draining && makesReading(report.event) && !sessions.continues(report)) return refuse(503)
      await sessions.handle(report)
      exitIfDrained()
      // What the host draws by, as any event may follow a change of the settings.
      return Response.json({ ...speakers(report.session), begun: sessions.isStreaming(report.client) })
    }
    case "/close-question":
      if (!text(body?.id, 10_000)) return refuse(400)
      player.closeQuestion(body.id)
      return refuse(204)
    case "/quit":
      // From a newer host: end once what plays and waits has been read.
      if (!(body?.version > VERSION)) return refuse(409)
      draining = true
      queueMicrotask(exitIfDrained)
      return refuse(204)
  }
  return refuse(404)
}

// The lock says no other daemon serves here, so a socket still there is a dead one's.
rmSync(socketPath(dir), { force: true })
// Without idleTimeout 0, Bun cuts the event stream after seconds of silence.
Bun.serve({ unix: socketPath(dir), idleTimeout: 0, fetch: handle } as Parameters<typeof Bun.serve>[0])

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, exit)
setInterval(() => {
  if (busy() || streams.size) idleSince = Date.now()
  else if (Date.now() - idleSince > IDLE_EXIT_MS) exit()
}, 30_000)
