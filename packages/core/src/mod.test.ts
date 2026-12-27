import { expect, test } from "bun:test"
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs"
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

// HOST-009, HOST-010: installs from GitHub run the committed builds.
test.each(["claude-code", "opencode"])("the committed %s build is made from this source", (name) => {
  const root = join(import.meta.dir, "../../..")
  const copy = mkdtempSync("/tmp/agent-aloud-build-")
  try {
    for (const path of ["package.json", "packages/core", `packages/${name}`])
      cpSync(join(root, path), join(copy, path), { recursive: true, verbatimSymlinks: true, filter: (from) => !/\/dist$/.test(from) })
    symlinkSync(join(root, "node_modules"), join(copy, "node_modules"))
    const built = Bun.spawnSync(["bun", "run", "bundle"], { cwd: join(copy, "packages", name) })
    expect(built.exitCode).toBe(0)
    const dist = (at: string) => {
      const dir = join(at, "packages", name, "dist")
      // Bun names a file's source by its path, which differs in the copy.
      const text = (file: string) => readFileSync(join(dir, file), "utf8").replace(/^\/\/ \S+$/gm, "")
      return new Map(readdirSync(dir).sort().map((file) => [file, Bun.hash(text(file))]))
    }
    if (!Bun.deepEquals(dist(copy), dist(root))) throw new Error(`packages/${name}/dist is out of date: run \`bun run build\``)
  } finally {
    rmSync(copy, { recursive: true })
  }
}, 30_000)

// npm builds a git package that has one of these scripts, which can't work outside this repo.
test("OpenCode can install the plugin from git", () => {
  const { scripts, dependencies } = JSON.parse(readFileSync(join(import.meta.dir, "../../opencode/package.json"), "utf8"))
  for (const name of ["build", "prepare", "prepack", "preinstall", "install", "postinstall"]) expect(scripts).not.toHaveProperty(name)
  expect(dependencies).toBeUndefined()
})

test("the plugin has the repo's version, and the marketplace lists it", () => {
  const json = (path: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../..", path), "utf8"))
  const plugin = json("packages/claude-code/.claude-plugin/plugin.json")
  expect(plugin.version).toBe(json("package.json").version)
  // Not a folder path, which Claude Code calls a local plugin and won't mark for update. So it names the branch
  // it is on: `main` for what is merged there, `dev` otherwise (docs/releasing.md).
  const [{ name, source }] = json(".claude-plugin/marketplace.json").plugins
  expect(name).toBe(plugin.name)
  expect(source).toMatchObject({ source: "git-subdir", path: "packages/claude-code" })
  const { GITHUB_BASE_REF, GITHUB_REF_NAME } = process.env
  expect((GITHUB_BASE_REF || GITHUB_REF_NAME) === "main" ? ["main"] : ["dev", "main"]).toContain(source.ref)
})
