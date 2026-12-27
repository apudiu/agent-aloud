import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createClient } from "./client.ts"
import type { PlayerState } from "./player.ts"
import { present } from "./presence.ts"
import { VERSION } from "./protocol.ts"

// Real daemons over real sockets, with silent stand-ins for Piper and pw-play. The stand-in pw-play "sounds"
// for the seconds its text ends in ("Hello ~0.5"), writing its process ID and text every 10 ms, so the
// log shows whether two ever sounded together.
// They all run at once, which a small CI machine takes longer over.
setDefaultTimeout(20_000)
const root = mkdtempSync("/tmp/aa-")
const bin = join(root, "bin")
mkdirSync(bin)
const script = (name: string, body: string) => writeFileSync(join(bin, name), `#!/usr/bin/python3\n${body}`, { mode: 0o755 })
script("piper", "import sys\nsys.stdout.write(sys.stdin.read())\n")
script(
  "pw-play",
  `import os, signal, sys, time
text = sys.stdin.read().strip()
if "Stubborn" in text:
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
if "Env" in text:
    text = os.environ.get("XDG_RUNTIME_DIR", "none") + " " + text
end = time.time() + float(text.split("~")[1])
with open(os.environ["HOME"] + "/sound.log", "a", buffering=1) as log:
    while time.time() < end:
        log.write(f"{os.getpid()} {text}\\n")
        time.sleep(0.01)
`,
)

const cleanups: (() => void)[] = []
const daemons = (dir: string) =>
  Bun.spawnSync(["pgrep", "-f", `daemon.ts ${dir}$`]).stdout.toString().split("\n").filter(Boolean).map(Number)
  // flock's own command line names the daemon too; it isn't one. Nor is a process that has just ended.
  .filter((pid) => {
    try {
      return !readFileSync(`/proc/${pid}/cmdline`, "utf8").startsWith("flock")
    } catch {
      return false
    }
  })
afterAll(() => {
  for (const cleanup of cleanups) cleanup()
  rmSync(root, { recursive: true, force: true })
})

// A socket's file is there a moment before its daemon answers.
async function answering(unix: string) {
  for (const end = Date.now() + 6000; Date.now() < end; await Bun.sleep(15))
    if (await fetch("http://d/hello", { unix } as RequestInit).then((r) => r.ok, () => false)) return
  throw new Error(`nothing answers on ${unix}`)
}

let count = 0
// A home directory with settings, and a place for the daemon's socket.
function setup() {
  const base = join(root, String(++count))
  const home = join(base, "home")
  mkdirSync(join(home, ".config/agent-aloud"), { recursive: true })
  writeFileSync(join(home, ".config/agent-aloud/settings.json"), JSON.stringify({ piper: join(bin, "piper") }))
  const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` }
  const place = (name = "run") => {
    const dir = join(base, name)
    cleanups.push(() => daemons(dir).forEach((pid) => process.kill(pid, "SIGKILL")))
    return dir
  }
  const dir = place()
  const client = (id: string, at = dir, create = createClient) => {
    const states: PlayerState[] = []
    const stops: number[] = []
    const closes: number[] = []
    const speaker = create({ id, dir: at, env, onState: (state) => states.push(state), onStopped: () => stops.push(1), onClosed: () => closes.push(1) })
    cleanups.push(() => speaker.close())
    return { speaker, states, stops, closes }
  }
  const lines = () => {
    const path = join(home, "sound.log")
    return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean) : []
  }
  // The texts in the order they sounded. Fails if one sounded again after another began: an overlap.
  const heard = () => {
    const runs = lines().filter((line, i, all) => line !== all[i - 1])
    expect(new Set(runs).size).toBe(runs.length)
    return runs.map((run) => run.slice(run.indexOf(" ") + 1))
  }
  return { dir, place, client, heard, lines, env }
}
// Core as an older version of itself.
let olderCopy = ""
function older() {
  if (olderCopy) return olderCopy
  const src = join(root, "older/src")
  cpSync(import.meta.dir, src, { recursive: true })
  symlinkSync(join(import.meta.dir, "../node_modules"), join(root, "older/node_modules"))
  const protocol = readFileSync(join(src, "protocol.ts"), "utf8")
  writeFileSync(join(src, "protocol.ts"), protocol.replace(/VERSION = \d+/, "VERSION = 0"))
  return (olderCopy = src)
}
const reading = (text: string, extra: object = {}) => ({ text, sound: { voice: "v", speed: 1 }, ...extra })
async function until(check: () => boolean, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(15)) if (check()) return
  throw new Error(`timed out waiting for ${check}`)
}

test.concurrent("two hosts starting at once share one daemon and one voice", async () => {
  const { dir, client, heard } = setup()
  const a = client("a")
  const b = client("b")
  a.speaker.enqueue(reading("A ~0.4", { sessionID: "s" }))
  b.speaker.enqueue(reading("B ~0.4"))
  await until(() => heard().length === 2)
  expect(daemons(dir).length).toBe(1)
  // Both see every reading (CTL-020).
  expect(b.states).toContainEqual({ speaking: true, sessionID: "s" })
  await until(() => !a.speaker.state.speaking && !b.speaker.state.speaking)
  expect(heard().sort()).toEqual(["A ~0.4", "B ~0.4"])
})

// READ-034
test.concurrent("a daemon killed while reading: the next one's voice never overlaps the old sound", async () => {
  const { dir, client, heard } = setup()
  const { speaker, states } = client("a")
  speaker.say(reading("Old ~1.5"))
  await until(() => heard().includes("Old ~1.5"))
  // The sound can start before its state arrives here.
  await until(() => speaker.state.speaking)
  process.kill(daemons(dir)[0]!, "SIGKILL")
  await until(() => !speaker.state.speaking)
  expect(states.at(-1)).toEqual({ speaking: false })
  speaker.say(reading("New ~0.3"))
  await until(() => heard().length === 2)
  expect(heard()).toEqual(["Old ~1.5", "New ~0.3"])
})

// READ-034
test.concurrent("two daemons in different places still make one voice", async () => {
  const { client, heard, place } = setup()
  client("a").speaker.say(reading("A ~0.8"))
  client("b", place("other")).speaker.say(reading("B ~0.8"))
  await until(() => heard().length === 2)
  await Bun.sleep(900)
  expect(heard().length).toBe(2)
})

test.concurrent("many quick replacements never overlap", async () => {
  const { client, heard } = setup()
  const a = client("a").speaker
  const b = client("b").speaker
  for (let i = 0; i < 15; i++) {
    ;(i % 2 ? a : b).say(reading(`R${i} ~2`))
    await Bun.sleep(i % 3 ? 5 : 90)
  }
  // Only one host's readings keep their order, so both send a last one, and either may sound last.
  a.say(reading("Last a ~0.2"))
  b.say(reading("Last b ~0.2"))
  await until(() => heard().at(-1)?.startsWith("Last") === true && !a.state.speaking && !b.state.speaking)
  heard()
})

// READ-021: the user's choice of what a new message does, across two agent tools.
test.concurrent("a new message from another host replaces the current reading, or waits for it", async () => {
  const { client, heard } = setup()
  const a = client("a").speaker
  const b = client("b").speaker
  a.enqueue(reading("First ~30"))
  await until(() => heard().length === 1)
  b.cutIn(reading("Replaces it ~0.6"), false)
  await until(() => heard().length === 2)
  a.enqueue(reading("Waits ~0.2"))
  await Bun.sleep(200)
  expect(heard()).toEqual(["First ~30", "Replaces it ~0.6"])
  await until(() => heard().length === 3)
  expect(heard()).toEqual(["First ~30", "Replaces it ~0.6", "Waits ~0.2"])
})

test.concurrent("stop while the daemon starts leaves silence, and the next reading plays", async () => {
  const { client, heard } = setup()
  const { speaker } = client("a")
  speaker.say(reading("Never ~0.3"))
  speaker.stop(true)
  await Bun.sleep(900)
  expect(heard()).toEqual([])
  speaker.say(reading("Next ~0.2"))
  await until(() => heard().length === 1)
  expect(heard()).toEqual(["Next ~0.2"])
})

test.concurrent("a stop alone starts no daemon", async () => {
  const { dir, client } = setup()
  client("a").speaker.stop(true)
  await Bun.sleep(300)
  expect(existsSync(dir)).toBe(false)
})

// READ-016
test.concurrent("a question answered before its reading is sent isn't read", async () => {
  const { client, heard } = setup()
  const { speaker } = client("a")
  speaker.enqueue(reading("Question ~0.3", { questionID: "q" }))
  speaker.enqueue(reading("Reply ~0.2"))
  speaker.closeQuestion("q")
  await until(() => heard().length > 0)
  await Bun.sleep(400)
  expect(heard()).toEqual(["Reply ~0.2"])
})

// READ-036
test.concurrent("the user's stop reaches what other hosts hold; a prompt's stop doesn't", async () => {
  const { client, heard } = setup()
  const a = client("a")
  const b = client("b")
  b.speaker.start()
  a.speaker.say(reading("Long ~5"))
  await until(() => heard().length === 1 && b.speaker.state.speaking)
  a.speaker.stop(false)
  await until(() => !b.speaker.state.speaking)
  expect(b.stops).toEqual([])
  b.speaker.stop(true)
  await until(() => a.stops.length === 1)
  expect(b.stops).toEqual([])
})

// READ-035
test.concurrent("a closed host's reading ends; the others' go on", async () => {
  const { client, heard } = setup()
  const a = client("a")
  const b = client("b")
  a.speaker.say(reading("Mine ~30"))
  await until(() => heard().length === 1)
  b.speaker.enqueue(reading("Theirs ~0.2"))
  await Bun.sleep(100)
  a.speaker.close()
  await Bun.sleep(3000)
  expect(heard()).toEqual(["Mine ~30"])
  await until(() => heard().length === 2, 5000)
  expect(heard()).toEqual(["Mine ~30", "Theirs ~0.2"])
}, 15_000)

// READ-035: OpenCode's desktop app quits while its background service, the host, lives on.
test.concurrent("an app that closes takes its service's readings; one that reloads doesn't", async () => {
  const { client, heard, dir } = setup()
  const service = client("app-1")
  const other = client("b")
  const first = present("app", "app-", dir)
  service.speaker.say(reading("Going ~30"))
  await until(() => heard().length === 1)
  other.speaker.enqueue(reading("Theirs ~0.2"))
  // Long enough to have found the daemon, which it doesn't start.
  await Bun.sleep(1200)
  // A reload: the old instance ends, then the next one starts.
  first.handOver()
  await Bun.sleep(300)
  const second = present("app", "app-", dir)
  await Bun.sleep(5500)
  expect(service.closes).toEqual([])
  expect(heard()).toEqual(["Going ~30"])
  second.leave()
  await until(() => heard().length === 2, 1000)
  expect(service.closes).toEqual([1])
  expect(other.closes).toEqual([])
  // Its last window closed, then one opened.
  second.enter()
  service.speaker.say(reading("Still works ~1"))
  await until(() => heard().length === 3)
  await Bun.sleep(500)
  expect(service.closes).toEqual([1])
}, 20_000)

// READ-019
test.concurrent("a host that comes back at once keeps its reading; a quiet stream stays open", async () => {
  const { client, heard, dir } = setup()
  client("other").speaker.start()
  const first = client("a")
  first.speaker.say(reading("Going ~17"))
  await until(() => heard().length === 1)
  first.speaker.close()
  const again = client("a")
  again.speaker.start()
  await until(() => again.speaker.state.speaking)
  await Bun.sleep(15_500)
  expect(again.states).toEqual([{ speaking: true }])
  expect(existsSync(join(dir, "speech.log"))).toBe(false)
  await until(() => !again.speaker.state.speaking)
}, 25_000)

test.concurrent("an older daemon finishes its reading, then the newer one takes over", async () => {
  const { dir, client, heard, env } = setup()
  const src = older()
  mkdirSync(dir, { mode: 0o700 })
  Bun.spawn(["setsid", "-f", "flock", "-n", "-o", join(dir, "lock"), process.execPath, join(src, "daemon.ts"), dir], {
    env: { ...env, BUN_BE_BUN: "1" },
    stdio: ["ignore", "ignore", "ignore"],
  })
  const unix = join(dir, "speech.sock")
  const post = (path: string, body: object) =>
    fetch(`http://d${path}`, { unix, method: "POST", body: JSON.stringify(body) } as RequestInit)
  await answering(unix)
  await post("/play", { client: "old", how: "say", reading: reading("Old ~1") })
  await until(() => heard().length === 1)
  client("a").speaker.enqueue(reading("New ~0.2"))
  await until(() => heard().length === 2)
  expect(heard()).toEqual(["Old ~1", "New ~0.2"])
  expect(await (await fetch("http://d/hello", { unix } as RequestInit)).json()).toMatchObject({ version: VERSION })
  // An older host doesn't send the newer daemon away.
  expect((await post("/quit", { version: 0 })).status).toBe(409)
})

// READ-036, CTL-020
test.concurrent("during a takeover the old host keeps its reading, and both hosts' readings follow", async () => {
  const { client, heard, dir } = setup()
  const { createClient: createOld } = await import(join(older(), "client.ts"))
  const old = client("old", dir, createOld)
  const fresh = client("fresh")
  old.speaker.say(reading("Old ~6.5"))
  await until(() => heard().length === 1)
  fresh.speaker.enqueue(reading("Fresh ~0.3"))
  await until(() => fresh.speaker.state.speaking)
  await Bun.sleep(300)
  old.speaker.enqueue(reading("Old again ~0.3"))
  await until(() => heard().length === 3, 12_000)
  expect(heard().toSorted()).toEqual(["Fresh ~0.3", "Old again ~0.3", "Old ~6.5"])
  await until(() => !old.speaker.state.speaking && !fresh.speaker.state.speaking)
}, 20_000)

test.concurrent("stop during a takeover is at once and reaches the host that waits", async () => {
  const { client, heard, dir } = setup()
  const { createClient: createOld } = await import(join(older(), "client.ts"))
  const old = client("old", dir, createOld)
  const fresh = client("fresh")
  old.speaker.say(reading("Old ~20"))
  await until(() => heard().length === 1)
  fresh.speaker.enqueue(reading("Fresh ~0.3"))
  await until(() => fresh.speaker.state.speaking)
  await Bun.sleep(300)
  old.speaker.enqueue(reading("Old again ~0.3"))
  old.speaker.stop(true)
  await until(() => !fresh.speaker.state.speaking && !old.speaker.state.speaking, 1000)
  await Bun.sleep(1500)
  expect(heard()).toEqual(["Old ~20"])
}, 20_000)

// READ-038
test.concurrent("a session whose process ends goes silent at once; one that only reloads keeps its reading", async () => {
  const { dir, client, heard } = setup()
  const other = client("other")
  other.speaker.start()
  await until(() => existsSync(join(dir, "speech.sock")))
  const unix = join(dir, "speech.sock")
  // Stands for the agent tool's own process.
  const tool = Bun.spawn(["sleep", "60"])
  cleanups.push(() => tool.kill())
  const connect = () => {
    const controller = new AbortController()
    void fetch(`http://d/events?client=mod&pid=${tool.pid}`, { unix, signal: controller.signal } as RequestInit)
      .then((response) => response.text())
      .catch(() => {})
    return controller
  }
  const first = connect()
  const session = { id: "s", project: dir, root: dir }
  const event = { type: "read", id: "x", text: "Going ~30", update: false }
  const sent = await fetch("http://d/session", { unix, method: "POST", body: JSON.stringify({ client: "mod", session, event }) } as RequestInit)
  expect(await sent.json()).toEqual({ reply: true, answer: true, begun: false })
  await until(() => heard().length === 1)
  other.speaker.enqueue(reading("Next ~0.2"))
  first.abort()
  await Bun.sleep(1000)
  const second = connect()
  await Bun.sleep(4800)
  expect(heard()).toEqual(["Going ~30"])
  tool.kill()
  second.abort()
  await until(() => heard().length === 2, 1000)
  expect(heard()[1]).toBe("Next ~0.2")
}, 15_000)

// A daemon told to make way, spoken to as the Claude Code mod does.
async function makingWay() {
  const { dir, client, heard, env } = setup()
  writeFileSync(join(env.HOME, ".config/agent-aloud/settings.json"), JSON.stringify({ piper: join(bin, "piper"), interrupt: "both", projects: ["/p"], openOnly: false, voicesDir: join(bin, "voices"), secondaryVoice: "two" }))
  mkdirSync(join(bin, "voices"), { recursive: true })
  for (const end of ["", ".json"]) writeFileSync(join(bin, `voices/two.onnx${end}`), "{}")
  const other = client("other")
  other.speaker.start()
  const unix = join(dir, "speech.sock")
  await answering(unix)
  const controller = new AbortController()
  void fetch("http://d/events?client=mod&pid=999999999", { unix, signal: controller.signal } as RequestInit).then((r) => r.text()).catch(() => {})
  const post = async (path: string, body: object) =>
    (await fetch(`http://d${path}`, { unix, method: "POST", body: JSON.stringify(body) } as RequestInit)).status
  const send = (event: object) => post("/session", { client: "mod", session: { id: "s", project: "/p", root: dir }, event })
  return { dir, heard, controller, post, send }
}

test.concurrent("a daemon making way ends though the message it waited for was dropped", async () => {
  const { dir, controller, post, send } = await makingWay()
  const [old] = daemons(dir)
  await send({ type: "text", id: "x", text: "Held ~0.1" })
  await post("/quit", { version: VERSION + 1 })
  await Bun.sleep(50)
  controller.abort()
  // The other host has a stream open all along, so only the drop can end it.
  await until(() => !daemons(dir).includes(old!), 2000)
})

test.concurrent("a daemon making way still obeys what stops a reading, and takes no new one", async () => {
  const { dir, heard, post, send } = await makingWay()
  const [old] = daemons(dir)
  await send({ type: "read", id: "x", text: "Going ~20", update: false })
  await until(() => heard().length === 1)
  await post("/quit", { version: VERSION + 1 })
  expect(await send({ type: "text", id: "y", text: "New ~0.1" })).toBe(503)
  expect(await send({ type: "prompt" })).toBe(200)
  // Nothing left to read, so it ends long before the 20 seconds are over.
  await until(() => !daemons(dir).includes(old!), 2000)
})

test.concurrent("a directory others can enter gets no text and no log", async () => {
  const { client, dir } = setup()
  mkdirSync(dir)
  chmodSync(dir, 0o777)
  const got: string[] = []
  const server = Bun.serve({
    unix: join(dir, "speech.sock"),
    fetch: async (request: Request) => {
      got.push(request.url + (await request.text()))
      return Response.json({ protocol: 1, version: 99, draining: false })
    },
  } as Parameters<typeof Bun.serve>[0])
  const { speaker } = client("a")
  speaker.say(reading("Secret ~0.1"))
  speaker.stop(true)
  await Bun.sleep(400)
  server.stop(true)
  expect(got).toEqual([])
  expect(existsSync(join(dir, "speech.log"))).toBe(false)
})

// READ-034
test.concurrent("a player that ignores being stopped is killed, and the next waits for that", async () => {
  const { client, heard } = setup()
  const { speaker } = client("a")
  speaker.say(reading("Stubborn ~30"))
  await until(() => heard().length === 1)
  speaker.say(reading("Next ~0.2"))
  await until(() => heard().length === 2, 3000)
  expect(heard()).toEqual(["Stubborn ~30", "Next ~0.2"])
})

test.concurrent("a frozen player whose daemon died doesn't silence the next daemon", async () => {
  const { client, heard, dir, lines } = setup()
  const { speaker } = client("a")
  speaker.say(reading("Frozen ~30"))
  await until(() => heard().length === 1)
  // The sound can start before its state arrives here.
  await until(() => speaker.state.speaking)
  process.kill(Number(lines()[0]!.split(" ")[0]), "SIGSTOP")
  process.kill(daemons(dir)[0]!, "SIGKILL")
  await until(() => !speaker.state.speaking)
  speaker.say(reading("Next ~0.2"))
  await until(() => heard().length === 2, 3000)
})

test.concurrent("a daemon told to end takes its sound with it", async () => {
  const { client, heard, dir, lines } = setup()
  const { speaker } = client("a")
  speaker.say(reading("Stubborn ~30"))
  await until(() => heard().length === 1)
  process.kill(daemons(dir)[0]!, "SIGTERM")
  await until(() => !speaker.state.speaking)
  await Bun.sleep(50)
  const count = lines().length
  await Bun.sleep(150)
  expect(lines().length).toBe(count)
})

test.concurrent("pw-play finds PipeWire though the host that started the daemon had no XDG_RUNTIME_DIR", async () => {
  const { client, heard, env } = setup()
  delete (env as NodeJS.ProcessEnv).XDG_RUNTIME_DIR
  client("a").speaker.say(reading("Env ~0.1"))
  await until(() => heard().length === 1)
  const runtime = `/run/user/${process.getuid!()}`
  expect(heard()).toEqual([`${existsSync(runtime) ? runtime : "none"} Env ~0.1`])
})

test.concurrent("what isn't a reading is refused", async () => {
  const { dir, client, heard } = setup()
  const { speaker } = client("a")
  speaker.start()
  const unix = join(dir, "speech.sock")
  await answering(unix)
  const play = (body: unknown) =>
    fetch("http://d/play", { unix, method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) } as RequestInit)
  const good = { client: "a", how: "say", reading: reading("Fine ~0.1") }
  for (const bad of [
    "{",
    { ...good, client: "" },
    { ...good, how: "stop" },
    { ...good, reading: { ...good.reading, sound: { voice: "../x", speed: 1 } } },
    { ...good, reading: { ...good.reading, sound: { voice: "v", speed: 1.33 } } },
    { ...good, reading: { ...good.reading, text: 3 } },
  ])
    expect((await play(bad)).status).toBe(400)
  expect((await play(good)).status).toBe(204)
  await until(() => heard().length === 1)
})

// READ-042
const part = (text: string, extra: object = {}) => reading(text, { stream: "m", open: true, sessionID: "s", ...extra })

test.concurrent("a message is read while it is written, and Stop ends it for good", async () => {
  const { client, heard } = setup()
  const { speaker } = client("a")
  speaker.cutIn(part("One ~0.2"), false)
  await until(() => heard().length === 1)
  await Bun.sleep(400)
  expect(speaker.state.speaking).toBe(true)
  speaker.enqueue(part("One ~0.2\nTwo ~0.2", { continues: true }))
  await until(() => heard().length === 2)
  speaker.stop(true)
  speaker.enqueue(part("One ~0.2\nTwo ~0.2\nThree ~0.2", { continues: true, open: false }))
  speaker.enqueue(reading("After ~0.2"))
  await until(() => heard().includes("After ~0.2"))
  expect(heard()).toEqual(["One ~0.2", "Two ~0.2", "After ~0.2"])
})

test.concurrent("a daemon making way reads its message to the end; a new one doesn't start it over", async () => {
  const { client, heard, dir } = setup()
  const { speaker } = client("a")
  speaker.enqueue(part("One ~0.3"))
  await until(() => heard().length === 1)
  await fetch("http://d/quit", { unix: join(dir, "speech.sock"), method: "POST", body: JSON.stringify({ version: VERSION + 1 }) } as RequestInit)
  // Refused, so the client's queue waits for the next daemon from here on.
  speaker.enqueue(reading("Next ~0.2"))
  await Bun.sleep(300)
  speaker.enqueue(part("One ~0.3\nTwo ~0.3", { continues: true }))
  await until(() => heard().length === 2)
  speaker.enqueue(part("One ~0.3\nTwo ~0.3\nThree ~0.3", { continues: true, open: false }))
  await until(() => heard().includes("Next ~0.2"), 12_000)
  await Bun.sleep(300)
  expect(heard()).toEqual(["One ~0.3", "Two ~0.3", "Three ~0.3", "Next ~0.2"])
})

test.concurrent("the rest of a message reaches a daemon making way, though it was queued before that was known", async () => {
  const { client, heard, dir } = setup()
  const { speaker } = client("a")
  speaker.enqueue(part("One ~0.2"))
  await until(() => heard().length === 1)
  await fetch("http://d/quit", { unix: join(dir, "speech.sock"), method: "POST", body: JSON.stringify({ version: VERSION + 1 }) } as RequestInit)
  speaker.enqueue(reading("Next ~0.2", { sessionID: "other" }))
  speaker.enqueue(part("One ~0.2\nTwo ~0.2", { continues: true, open: false }))
  await until(() => heard().includes("Next ~0.2"), 12_000)
  expect(heard()).toEqual(["One ~0.2", "Two ~0.2", "Next ~0.2"])
})
