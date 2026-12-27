import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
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
