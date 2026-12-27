import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import type { Player, PlayerState } from "./player.ts"

// The player reads the settings, and reading them can create the file (SET-016): never in the real home.
const home = mkdtempSync(join(tmpdir(), "agent-aloud-player-"))
const os = await import("node:os")
mock.module("node:os", () => ({ ...os, homedir: () => home }))
const { createPlayer, SWITCH_GAP_MS } = await import("./player.ts")
const { settingsPath } = await import("./settings.ts")
afterAll(() => rmSync(home, { recursive: true, force: true }))

test("the settings live in the throwaway home", () => {
  expect(settingsPath().startsWith(home)).toBe(true)
})

class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  killed = false
  constructor(readonly command: string) {
    super()
  }
  kill() {
    if (!this.killed) queueMicrotask(() => this.emit("exit"))
    this.killed = true
    return true
  }
}

let children: FakeChild[]
let spoken: string[]
let states: PlayerState[]
let player: Player
const spawn = ((command: string) => {
  const child = new FakeChild(command)
  children.push(child)
  if (command !== "pw-play" && command !== "ffmpeg") child.stdin.on("data", (chunk) => spoken.push(String(chunk)))
  return child
}) as any
const reading = (text: string, extra: object = {}) => ({ text, sound: { voice: "v", speed: 1 }, ...extra })
const settle = () => Bun.sleep(5)
const output = () => children.filter((child) => child.command === "pw-play").at(-1)!
const finish = async () => {
  output().emit("exit")
  await settle()
}

beforeEach(() => {
  children = []
  spoken = []
  states = []
  player = createPlayer((state) => states.push(state), { spawn })
})

// READ-006
test("say cuts off what plays and what waits", async () => {
  player.say(reading("One"))
  player.enqueue(reading("Two"))
  player.say(reading("Three", { sessionID: "s", key: "k" }))
  await settle()
  await finish()
  expect(spoken).toEqual(["One", "Three"])
  expect(states.at(-2)).toEqual({ speaking: true, sessionID: "s", key: "k" })
  expect(player.state).toEqual({ speaking: false })
  expect(player.busy).toBe(false)
})

test("enqueue waits for every paragraph of the current reading", async () => {
  player.enqueue(reading("One\n\nTwo"))
  player.enqueue(reading("Three"))
  await settle()
  expect(spoken).toEqual(["One"])
  await finish()
  await finish()
  expect(spoken).toEqual(["One", "Two", "Three"])
})

// READ-022
describe("cutting in", () => {
  test("at once: the rest is dropped and the new message starts after the pause", async () => {
    player.say(reading("One\nTwo"))
    player.cutIn(reading("New"), false)
    player.cutIn(reading("Newer"), false)
    await settle()
    expect(player.busy).toBe(true)
    await Bun.sleep(SWITCH_GAP_MS - 100)
    expect(spoken).toEqual(["One"])
    await Bun.sleep(150)
    expect(spoken).toEqual(["One", "New"])
    await finish()
    expect(spoken).toEqual(["One", "New", "Newer"])
  })

  test("after the paragraph: it plays to its end first", async () => {
    player.say(reading("One\nTwo"))
    player.cutIn(reading("New"), true)
    await settle()
    expect(output().killed).toBe(false)
    await finish()
    await Bun.sleep(SWITCH_GAP_MS + 50)
    expect(spoken).toEqual(["One", "New"])
  })

  test("stop during the pause leaves silence", async () => {
    player.say(reading("One"))
    player.cutIn(reading("New"), false)
    await settle()
    player.stop()
    await Bun.sleep(SWITCH_GAP_MS + 50)
    expect(spoken).toEqual(["One"])
    expect(player.busy).toBe(false)
    expect(player.state).toEqual({ speaking: false })
  })
})

// READ-016
test("closing a question drops its reading: playing, waiting or still to come", async () => {
  player.say(reading("Asked\nRecommended", { questionID: "q1" }))
  player.enqueue(reading("Other", { questionID: "q2" }))
  player.enqueue(reading("Reply"))
  player.closeQuestion("q2")
  player.closeQuestion("q1")
  await settle()
  expect(spoken).toEqual(["Asked", "Reply"])
  await finish()
  player.say(reading("Late", { questionID: "q1" }))
  await settle()
  expect(spoken).toEqual(["Asked", "Reply"])
  expect(player.busy).toBe(false)
})

test("a program that can't start doesn't hang the player", async () => {
  const error = spyOn(console, "error").mockImplementation(() => {})
  for (const command of ["pw-play", "piper"]) {
    player.say(reading("One"))
    const child = children.at(command === "pw-play" ? -1 : -2)!
    child.emit("error", new Error("ENOENT"))
    await settle()
    expect(player.busy).toBe(false)
    expect(player.state).toEqual({ speaking: false })
  }
  error.mockRestore()
})

test("above 2x, ffmpeg sits between Piper and pw-play", () => {
  player.say({ text: "Fast", sound: { voice: "v", speed: 3 } })
  expect(children.map((child) => child.command).slice(1)).toEqual(["pw-play", "ffmpeg"])
})

// READ-035
test("a host that is gone loses its readings, in the pause before one too; the others' play on", async () => {
  player.say(reading("Mine\nMore", { client: "a" }))
  player.enqueue(reading("Also mine", { client: "a" }))
  player.enqueue(reading("Theirs", { client: "b" }))
  player.dropClient((client) => client === "a")
  await settle()
  expect(spoken).toEqual(["Mine", "Theirs"])
  player.cutIn(reading("Cut in", { client: "a" }), false)
  await settle()
  player.dropClient((client) => client === "a")
  expect(player.busy).toBe(false)
  expect(player.state).toEqual({ speaking: false })
  await Bun.sleep(SWITCH_GAP_MS + 50)
  expect(spoken).toEqual(["Mine", "Theirs"])
})

test("a program that throws when started is skipped, and the next reading plays", async () => {
  const error = spyOn(console, "error").mockImplementation(() => {})
  let broken = true
  const fragile = createPlayer((state) => states.push(state), {
    spawn: ((command: string) => {
      if (broken) throw new Error("no such program")
      return spawn(command, [], {})
    }) as any,
  })
  fragile.say(reading("Lost"))
  expect(fragile.state).toEqual({ speaking: false })
  broken = false
  fragile.say(reading("Heard"))
  await settle()
  expect(spoken).toEqual(["Heard"])
  error.mockRestore()
})

// READ-034; that the lock works is in daemon.test.ts.
test("pw-play runs under the voice lock", () => {
  const locked = createPlayer(() => {}, { spawn, voiceLock: "/x/voice.lock" })
  locked.say(reading("One"))
  expect(children.at(-1)!.command).toBe("flock")
})
