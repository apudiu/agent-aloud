import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { firstParagraph, PROJECT_FILE, readProject, SPEEDS, wholeReply } from "./index.ts"

const dirs: string[] = []
const project = (contents?: string) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-aloud-test-"))
  dirs.push(dir)
  if (contents !== undefined) writeFileSync(join(dir, PROJECT_FILE), contents)
  return dir
}
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

// READ-003
describe("text clean-up", () => {
  const reply = [
    "## Result",
    "",
    "The **build** passed, see [the log](https://example.com/log) or https://example.com/raw for `bun test`.",
    "",
    "```sh",
    "bun test",
    "```",
    "",
    "| a | b |",
    "|---|---|",
    "",
    "- first item",
    "- second _item_",
    "",
    "---",
  ].join("\n")

  test("first paragraph skips headings, keeps link text, reads bare URLs as a link", () => {
    expect(firstParagraph(reply)).toBe("The build passed, see the log or a link for bun test.")
  })

  test("whole reply drops code, tables and rules; one paragraph per line; headings and items end as sentences", () => {
    expect(wholeReply(reply).split("\n")).toEqual([
      "Result.",
      "The build passed, see the log or a link for bun test.",
      "first item. second item",
    ])
  })

  test("nothing readable gives no paragraph", () => {
    expect(firstParagraph("```\ncode only\n```")).toBeUndefined()
    expect(wholeReply("| a | b |")).toBe("")
  })
})

// SET-002, SET-004
describe("project file", () => {
  test("reads JSONC with comments and trailing commas", () => {
    const dir = project(`// settings
{
  "enabled": false, // off here
  "mode": "full",
  "interrupt": "never",
  "finishParagraph": false,
  "speed": 1.4,
  "selectionButton": false,
  "replyButton": true,
}
`)
    expect(readProject(dir)).toEqual({
      enabled: false,
      mode: "full",
      interrupt: "never",
      finishParagraph: false,
      speed: 1.4,
      selectionButton: false,
      replyButton: true,
    })
  })

  test("ignores invalid values key by key, and voices that aren't installed", () => {
    const dir = project(`{ "enabled": "yes", "mode": "loud", "speed": 1.33, "voice": "no-such-voice", "replyButton": false }`)
    expect(readProject(dir)).toEqual({ replyButton: false })
  })

  test("ignores a file that doesn't parse", () => {
    expect(readProject(project(`{ "speed": 2, "mode": `))).toEqual({})
  })

  test("a missing file means no overrides", () => {
    expect(readProject(project())).toEqual({})
  })
})

// READ-011
describe("speed presets", () => {
  test("offers exactly the presets", () => {
    expect([...SPEEDS.keys()]).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3, 4])
  })

  test("Piper gets faster up to 2x; above it, ffmpeg tempo makes up the rest", () => {
    const entries = [...SPEEDS.entries()]
    for (let i = 1; i < entries.length; i++)
      expect(entries[i]![1].lengthScale).toBeLessThanOrEqual(entries[i - 1]![1].lengthScale)
    for (const [speed, { tempo }] of entries) {
      if (speed <= 2) expect(tempo).toBeUndefined()
      else expect(tempo).toBeCloseTo(speed / 2, 5)
    }
  })
})
