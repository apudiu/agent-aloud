import { afterAll, beforeEach, expect, mock, spyOn, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

// A throwaway home, in place before settings.ts loads: Bun's homedir() ignores a changed HOME.
const home = mkdtempSync(join(tmpdir(), "agent-aloud-core-"))
const os = await import("node:os")
mock.module("node:os", () => ({ ...os, homedir: () => home }))
const { defaults, readConfig, resetConfig, saveConfig, setProject, settingsPath, setSpeed, UnreadableSettings } =
  await import("./settings.ts")

const path = join(home, ".config/agent-aloud/settings.json")
const old = join(home, ".config/opencode/speak.json")
const put = (file: string, contents: string) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, contents)
}
const saved = () => JSON.parse(readFileSync(path, "utf8"))

spyOn(console, "error").mockImplementation(() => {})
beforeEach(() => rmSync(join(home, ".config"), { recursive: true, force: true }))
afterAll(() => rmSync(home, { recursive: true, force: true }))

test("the settings live in the throwaway home", () => {
  expect(settingsPath()).toBe(path)
})

test("no file means the defaults, and reading creates nothing", () => {
  expect(readConfig()).toEqual(defaults())
  expect(existsSync(path)).toBe(false)
})

// SET-016
test("OpenCode's settings are carried over once and left as they were", () => {
  const contents = `{ "speed": 2, "projects": ["/a"], "secondaryVoice": "x" }`
  put(old, contents)
  expect(readConfig()).toMatchObject({ speed: 2, projects: ["/a"], secondaryVoice: "x" })
  expect(saved()).toEqual({ speed: 2, projects: ["/a"], secondaryVoice: "x" })
  setSpeed(3)
  expect(readFileSync(old, "utf8")).toBe(contents)
  put(old, `{ "speed": 4 }`)
  expect(readConfig().speed).toBe(3)
})

test("an old file that doesn't parse creates nothing", () => {
  put(old, `{ "speed": `)
  expect(readConfig()).toEqual(defaults())
  expect(() => setSpeed(2)).toThrow(UnreadableSettings)
  expect(existsSync(path)).toBe(false)
})

test("a file that doesn't parse reads as the defaults and is never written over", () => {
  for (const contents of [`{ "projects": ["/a"], `, "[]", ""]) {
    put(path, contents)
    expect(readConfig()).toEqual(defaults())
    for (const write of [() => setSpeed(2), () => setProject("/b", true), resetConfig])
      expect(write).toThrow(UnreadableSettings)
    expect(readFileSync(path, "utf8")).toBe(contents)
  }
})

test("saving changes only its own key, keeps unknown ones and leaves no temporary file", () => {
  put(path, `{ "projects": ["/a"], "mode": "full", "later": 1 }`)
  setSpeed(2)
  setProject("/b", true)
  setProject("/a", false)
  expect(saved()).toEqual({ projects: ["/b"], mode: "full", later: 1, speed: 2 })
  saveConfig({ mode: undefined })
  expect(saved()).toEqual({ projects: ["/b"], later: 1, speed: 2 })
  expect(readdirSync(dirname(path))).toEqual(["settings.json"])
})

test("saving goes through a symlink and keeps the file's permissions", () => {
  const dotfile = join(home, ".config/dotfiles/speech.json")
  put(dotfile, "{}")
  chmodSync(dotfile, 0o600)
  mkdirSync(dirname(path), { recursive: true })
  symlinkSync(dotfile, path)
  setSpeed(2)
  expect(lstatSync(path).isSymbolicLink()).toBe(true)
  expect(JSON.parse(readFileSync(dotfile, "utf8"))).toEqual({ speed: 2 })
  expect(statSync(dotfile).mode & 0o777).toBe(0o600)
})

test("values of the wrong kind fall back one by one", () => {
  put(path, `{ "speed": 1.33, "mode": "loud", "interrupt": 1, "openOnly": "no", "projects": "x", "voice": 3, "finishParagraph": true }`)
  expect(readConfig()).toEqual({ ...defaults(), finishParagraph: true })
})

// CTL-013
test("reset keeps the opted-in projects and the Piper paths", () => {
  put(path, `{ "projects": ["/a"], "piper": "/opt/piper", "speed": 3, "secondaryVoice": "x" }`)
  resetConfig()
  expect(saved()).toEqual({ ...defaults(), projects: ["/a"], piper: "/opt/piper" })
})
