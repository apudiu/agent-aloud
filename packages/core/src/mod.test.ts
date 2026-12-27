import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { PROTOCOL, VERSION } from "./protocol.ts"
import { questionKey } from "./session.ts"

// The Claude Code mod can't import core, so it repeats these.
const source = (name: string) => readFileSync(join(import.meta.dir, "../../claude-code/hooks", name), "utf8")

test("the mod names the version and protocol of the core it ships", () => {
  expect(source("link.ts")).toContain(`export const VERSION = ${VERSION}\n`)
  expect(source("link.ts")).toContain(`export const PROTOCOL = ${PROTOCOL}\n`)
})

test("the question speaker waits for the key core gives a question's reading", () => {
  expect(source("register.tsx")).toContain(questionKey("${id}"))
})

// HOST-009: an install from GitHub runs the committed build, and updates go by the plugin's version.
test("the committed daemon is built from this source", () => {
  const mod = join(import.meta.dir, "../../claude-code")
  const out = mkdtempSync("/tmp/agent-aloud-build-")
  const build = ["bun", "build", "../core/src/daemon.ts", "--target=bun", `--outfile=${out}/daemon.ts.js`]
  expect(Bun.spawnSync(build, { cwd: mod }).exitCode).toBe(0)
  const same = readFileSync(`${out}/daemon.ts.js`, "utf8") === readFileSync(join(mod, "dist/daemon.ts.js"), "utf8")
  rmSync(out, { recursive: true })
  if (!same) throw new Error("packages/claude-code/dist is out of date: run `bun run build`")
})

test("the plugin has the repo's version, and the marketplace lists it", () => {
  const json = (path: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../..", path), "utf8"))
  const plugin = json("packages/claude-code/.claude-plugin/plugin.json")
  expect(plugin.version).toBe(json("package.json").version)
  expect(json(".claude-plugin/marketplace.json").plugins).toMatchObject([
    { name: plugin.name, source: "./packages/claude-code" },
  ])
})
