import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isImplementationPath, mixedTaskWarning, prdErrors, ROOT, stagedFindings, taskWarnings } from "./lib.ts"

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
  const dashboard = (rows: string, highest = "T-001") => `# Progress dashboard

Highest task ID: ${highest}

## Now

- one

## Active tasks

| ID | Task | Status | Owner | File |
|----|------|--------|-------|------|
${rows}
`
  // Updated today unless given: the lint warns about in-progress tasks left alone for days.
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
  const task = (status: string, updated = daysAgo(0)) =>
    `# T-001 · test\n\nStatus: ${status}\nStarted: 2026-12-14 · Updated: ${updated}\n`

  test("a task with a row and a known status is clean", () => {
    const dir = repo({
      "tasks/progress.md": dashboard("| T-001 | test | in progress | @x | [T-001-test.md](./T-001-test.md) |"),
      "tasks/T-001-test.md": task("in progress"),
    })
    expect(taskWarnings(dir)).toEqual([])
  })

  test("warns on an in-progress task left alone for more than a week", () => {
    const dir = repo({
      "tasks/progress.md": dashboard("| T-001 | test | in progress | @x | [T-001-test.md](./T-001-test.md) |"),
      "tasks/T-001-test.md": task("in progress", daysAgo(20)),
    })
    expect(taskWarnings(dir)).toEqual([expect.stringMatching(/^T-001-test\.md is in progress but not updated for (19|20|21) days$/)])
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

  test("warns on a task above the Highest task ID counter, and on a missing counter", () => {
    const dir = repo({
      "tasks/progress.md": dashboard("| T-002 | test | in progress | @x | [T-002-test.md](./T-002-test.md) |"),
      "tasks/T-002-test.md": task("in progress"),
    })
    expect(taskWarnings(dir)).toEqual(["T-002-test.md is above Highest task ID T-001; update tasks/progress.md"])
    const bare = repo({ "tasks/progress.md": dashboard("").replace("Highest task ID: T-001\n", "") })
    expect(taskWarnings(bare)).toEqual(["tasks/progress.md has no `Highest task ID: T-NNN` line"])
  })

  test("this repo's counter covers every task file", () => {
    expect(taskWarnings(ROOT).filter((warning) => warning.includes("Highest task ID"))).toEqual([])
  })
})

describe("uncommitted requirements from several tasks", () => {
  test("one task's requirements are fine", () => {
    expect(mixedTaskWarning("+| Source | User, 2026-12-14, T-004 |\n+| Status | Retired: x (T-004); replaced by READ-024 |")).toBeUndefined()
  })

  test("two tasks' requirements together are flagged", () => {
    expect(mixedTaskWarning("+| Source | User, 2026-12-14, T-005 |\n+| Source | User, 2026-12-14, T-004 |")).toBe(
      "uncommitted requirements cite T-004, T-005: commit one task before the next takes IDs (AGENTS.md)",
    )
  })

  test("a task a changed line already cited doesn't count", () => {
    const diff = "-| Source | User, 2026-12-14, T-001 |\n+| Source | User, 2026-12-14, T-001; more, T-004 |"
    expect(mixedTaskWarning(diff)).toBeUndefined()
  })
})

describe("staged scan", () => {
  const diff = (lines: string[]) => `+++ b/doc.md\n@@ -3,0 +4,${lines.length} @@\n${lines.join("\n")}\n`

  test("flags leaks on added lines with their line numbers", () => {
    // Built from pieces so this file doesn't trip the scan itself.
    const home = ["", "home", "alice", "notes"].join("/")
    const mail = ["bob", "example.com"].join("@")
    const session = ["ses", "abcdefghijklmnop"].join("_")
    const added = [`+see ${home}`, `+mail ${mail}`, `+id ${session}`, "+Co-Authored-By: Bot"]
    expect(stagedFindings(diff(added), ["doc.md"])).toEqual([
      "doc.md:4: home path",
      "doc.md:5: email",
      "doc.md:6: session ID",
      "doc.md:7: AI trailer",
    ])
  })

  test("ignores removed lines, ~ paths and rules that only name trailers", () => {
    const lines = [`-was ${["", "home", "alice"].join("/")}`, "+use ~/.config instead", '+no `Co-Authored-By` lines, no "Generated with" lines']
    expect(stagedFindings(diff(lines), ["doc.md"])).toEqual([])
  })

  test("flags staged local settings files", () => {
    expect(stagedFindings("", [".env", ".claude/settings.local.json", "src/env.ts"])).toEqual([
      ".env: local settings file staged",
      ".claude/settings.local.json: local settings file staged",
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
