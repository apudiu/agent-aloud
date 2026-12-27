// The speech daemon: one player for every host and session (ADR 0010). Started by client.ts as
// `bun daemon.ts <directory>` under a lock on that directory, so it is the only one there.
import { existsSync, rmSync } from "node:fs"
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
import { SPEEDS } from "./settings.ts"

// A host whose stream has been gone this long is closed; a reloading one is back sooner (READ-019, READ-035).
const CLIENT_GONE_MS = 5000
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

// The socket stays: the next daemon removes it, and by now it could be that one's already.
function exit() {
  draining = true
  player.shutdown()
  process.exit(0)
}
function exitIfDrained() {
  // Later than the answer to the request that led here.
  if (draining && !player.busy) setTimeout(() => !player.busy && exit(), 20)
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
  return reading
}

// `clients`: this is an app's presence, not a host's stream; when it goes, so do the readings of the clients
// whose IDs start so, though the process they come from may live on.
function events(client: string, clients?: string): Response {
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
    clearTimeout(gone.get(client))
    gone.set(
      client,
      setTimeout(() => {
        gone.delete(client)
        player.dropClient((id) => id === client)
      }, CLIENT_GONE_MS),
    )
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
    if (url.pathname === "/hello") return Response.json({ protocol: PROTOCOL, version: VERSION, draining } satisfies Hello)
    const client = url.searchParams.get("client")
    const clients = url.searchParams.get("clients") ?? undefined
    if (url.pathname === "/events" && text(client, 200)) return events(client, clients)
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
      if (draining) return refuse(503)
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
      player.stop()
      if (body.dropHeld === true) broadcast({ stopped: body.client })
      exitIfDrained()
      return refuse(204)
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
  if (player.busy || streams.size) idleSince = Date.now()
  else if (Date.now() - idleSince > IDLE_EXIT_MS) exit()
}, 30_000)
