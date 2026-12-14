import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isImplementationPath, prdErrors, ROOT, taskWarnings } from "./lib.ts"

const dirs: string[] = []
const repo = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-aloud-lint-"))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const registry = (highest: string) => `| File | Prefix | Covers | Highest ID |
|---|---|---|---|
| [area.md](area.md) | AREA | test | ${highest} |
`
const req = (id: string) => `### ${id} · name\n\nagent-aloud shall work.\n`

describe("PRD ID registry", () => {
  test("this repo's prd/ is clean", () => {
    expect(prdErrors(ROOT)).toEqual([])
  })

  test("accepts a complete sequence", () => {
    const dir = repo({ "prd/README.md": registry("AREA-002"), "prd/area.md": req("AREA-001") + req("AREA-002") })
    expect(prdErrors(dir)).toEqual([])
  })

  test("catches a missing ID (tombstones must stay), a duplicate and one above the registry", () => {
    const dir = repo({
      "prd/README.md": registry("AREA-002"),
      "prd/area.md": req("AREA-001") + req("AREA-001") + req("AREA-003"),
    })
    expect(prdErrors(dir)).toEqual([
      "prd/area.md: AREA-001 appears 2 times",
      "prd/area.md: AREA-003 is above the registry's AREA-002; update prd/README.md",
      "prd/area.md: AREA-002 is missing; retired requirements stay as tombstones",
    ])
  })

  test("catches unpadded IDs and prefixes outside the registry", () => {
    const dir = repo({ "prd/README.md": registry("AREA-001"), "prd/area.md": req("AREA-1") + req("ZZZ-001") })
    const errors = prdErrors(dir)
    expect(errors).toContain("prd/area.md: AREA-1 is not zero-padded to 3 digits")
    expect(errors).toContain("prd/area.md: ZZZ-001 doesn't use this file's prefix AREA")
    expect(errors).toContain("prd/area.md: prefix ZZZ is not in the registry")
  })
})

describe("task lint", () => {
  const dashboard = (rows: string) => `# Progress dashboard

## Now

- one

## Active tasks

| ID | Task | Status | Owner | File |
|----|------|--------|-------|------|
${rows}
`
  const task = (status: string) => `# T-001 · test\n\nStatus: ${status}\nStarted: 2026-12-14 · Updated: 2026-12-14\n`

  test("a task with a row and a known status is clean", () => {
    const dir = repo({
      "tasks/progress.md": dashboard("| T-001 | test | in progress | @x | [T-001-test.md](./T-001-test.md) |"),
      "tasks/T-001-test.md": task("in progress"),
    })
    expect(taskWarnings(dir)).toEqual([])
  })

  test("warns on a missing row, an unknown status and a row without a file", () => {
    const dir = repo({
      "tasks/progress.md": dashboard("| T-002 | ghost | planned | @x | [T-002-ghost.md](./T-002-ghost.md) |"),
      "tasks/T-001-test.md": task("doing"),
    })
    expect(taskWarnings(dir)).toEqual([
      'T-001-test.md: status "doing" is not one of planned | in progress | blocked | in review | deferred',
      "T-001-test.md has no dashboard row",
      "dashboard row T-002 has no task file",
      "dashboard links to missing T-002-ghost.md",
    ])
  })
})

describe("implementation paths", () => {
  test("code under packages/ and tools/ needs a task; docs don't", () => {
    expect(isImplementationPath("packages/opencode/index.ts")).toBe(true)
    expect(isImplementationPath(join(ROOT, "tools/agent-hooks/lib.ts"))).toBe(true)
    expect(isImplementationPath("packages/opencode/README.md")).toBe(false)
    expect(isImplementationPath("prd/reading.md")).toBe(false)
    expect(isImplementationPath("/elsewhere/packages/x.ts")).toBe(false)
  })
})
