// Shared checks behind the agent hooks: task lint, PRD ID registry, session brief, task nudge and stop
// reminder. Used by the Claude Code hook scripts here and the OpenCode plugin in .opencode/plugins/.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

export const ROOT = join(import.meta.dir, "..", "..")

const STATUSES = ["planned", "in progress", "blocked", "in review", "deferred"]
const DASHBOARD_CAP = 80
const TASK_CAP = 300
const NOW_CAP = 8
const STALE_DAYS = 7

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "")
const lines = (text: string) => text.split("\n")
export const today = () => new Date().toLocaleDateString("en-CA")

function git(args: string[]): string {
  const out = Bun.spawnSync(["git", ...args], { cwd: ROOT, stdout: "pipe", stderr: "ignore" })
  return out.exitCode === 0 ? out.stdout.toString() : ""
}

interface TaskFile {
  id: string
  file: string
  status: string
  updated: string
  lineCount: number
}

function taskFiles(dir: string): TaskFile[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => /^T-\d{3}-.+\.md$/.test(name))
    .map((file) => {
      const text = read(join(dir, file))
      return {
        id: file.slice(0, 5),
        file,
        status: text.match(/^Status:\s*(.+?)\s*$/m)?.[1] ?? "",
        updated: text.match(/Updated:\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? "",
        lineCount: lines(text).length,
      }
    })
}

export const inProgressTasks = (root = ROOT) =>
  taskFiles(join(root, "tasks")).filter((task) => task.status === "in progress")

// Highest T-NNN anywhere it can appear (task files in every worktree, the dashboard with its `Highest task
// ID` counter, the changelog, git history) + 1, so a shipped and deleted task's ID is never handed out
// again, even before its commit lands.
export function nextTaskId(): string {
  const seen = new Set<number>()
  const add = (text: string) => {
    for (const match of text.matchAll(/\bT-(\d{3})\b/g)) seen.add(Number(match[1]))
  }
  const worktrees = git(["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice(9))
  for (const tree of worktrees.length ? worktrees : [ROOT]) {
    const dir = join(tree, "tasks")
    if (existsSync(dir)) for (const name of readdirSync(dir)) add(name)
  }
  add(read(join(ROOT, "tasks", "progress.md")))
  add(read(join(ROOT, "CHANGELOG.md")))
  add(git(["log", "--all", "--format=%s%n%b"]))
  const max = Math.max(0, ...seen)
  return `T-${String(max + 1).padStart(3, "0")}`
}

// Warn-only consistency checks for tasks/.
export function taskWarnings(root = ROOT): string[] {
  const warnings: string[] = []
  const dashboard = read(join(root, "tasks", "progress.md"))
  const files = taskFiles(join(root, "tasks"))
  const rows = [...dashboard.matchAll(/^\|\s*(T-\d{3})\s*\|/gm)].map((match) => match[1]!)

  if (!dashboard) return ["tasks/progress.md is missing"]
  const highest = Number(dashboard.match(/^Highest task ID: T-(\d{3})\b/m)?.[1] ?? 0)
  if (!highest) warnings.push("tasks/progress.md has no `Highest task ID: T-NNN` line")
  if (lines(dashboard).length > DASHBOARD_CAP)
    warnings.push(`tasks/progress.md has ${lines(dashboard).length} lines (cap ~${DASHBOARD_CAP}): prune it`)
  const now = dashboard.split(/^## Now\s*$/m)[1]?.split(/^## /m)[0] ?? ""
  const nowBullets = lines(now).filter((line) => line.startsWith("- ")).length
  if (nowBullets > NOW_CAP) warnings.push(`Now has ${nowBullets} bullets (cap ${NOW_CAP}): replace, don't append`)

  const ids = new Map<string, string[]>()
  for (const task of files) ids.set(task.id, [...(ids.get(task.id) ?? []), task.file])
  for (const [id, names] of ids) if (names.length > 1) warnings.push(`${id} is used by ${names.join(", ")}`)

  for (const task of files) {
    if (!STATUSES.includes(task.status))
      warnings.push(`${task.file}: status "${task.status}" is not one of ${STATUSES.join(" | ")}`)
    if (!rows.includes(task.id)) warnings.push(`${task.file} has no dashboard row`)
    if (highest && Number(task.id.slice(2)) > highest)
      warnings.push(`${task.file} is above Highest task ID T-${String(highest).padStart(3, "0")}; update tasks/progress.md`)
    if (task.lineCount > TASK_CAP) warnings.push(`${task.file} has ${task.lineCount} lines (cap ${TASK_CAP})`)
    if (task.status === "in progress" && task.updated) {
      const age = (Date.parse(today()) - Date.parse(task.updated)) / 86_400_000
      if (age > STALE_DAYS) warnings.push(`${task.file} is in progress but not updated for ${Math.round(age)} days`)
    }
  }
  for (const id of rows) if (!ids.has(id)) warnings.push(`dashboard row ${id} has no task file`)
  for (const match of dashboard.matchAll(/\]\(\.\/([^)]+)\)/g))
    if (!existsSync(join(root, "tasks", match[1]!))) warnings.push(`dashboard links to missing ${match[1]}`)
  return warnings
}

// Uncommitted requirement changes (a `git diff` of prd/) whose Source or Status lines cite more than one
// task: their IDs interleave, so the tasks can't be committed apart. IDs a changed line already cited
// don't count.
export function mixedTaskWarning(diff: string): string | undefined {
  const cited = (sign: string) =>
    new Set(
      diff
        .split("\n")
        .filter((line) => line.startsWith(`${sign}| Source |`) || line.startsWith(`${sign}| Status |`))
        .flatMap((line) => [...line.matchAll(/\bT-\d{3}\b/g)].map((match) => match[0])),
    )
  const removed = cited("-")
  const added = [...cited("+")].filter((id) => !removed.has(id)).sort()
  if (added.length < 2) return undefined
  return `uncommitted requirements cite ${added.join(", ")}: commit one task before the next takes IDs (AGENTS.md)`
}

export const uncommittedWarnings = (): string[] => {
  const warning = mixedTaskWarning(git(["diff", "HEAD", "--", "prd"]))
  return warning ? [warning] : []
}

// What must never be committed to this public repo (AGENTS.md → Never), checked on the lines a staged
// diff adds so an agent needn't read the whole diff. `paths` are the staged file names.
const LEAKS: [string, RegExp][] = [
  ["home path", /(?:\/home|\/Users)\/[A-Za-z0-9._-]+/],
  ["email", /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i],
  ["session ID", /\bses_[A-Za-z0-9]{12,}\b/],
  ["token", /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,})/],
  // A real trailer or footer starts its line; rules that merely name them don't.
  ["AI trailer", /^\+\s*(?:co-authored-by:\s*\S|(?:🤖\s*)?generated with\b)/i],
]
const LOCAL_FILES = /(^|\/)(\.env(\..*)?|settings\.local\.json)$/

export function stagedFindings(diff: string, paths: string[]): string[] {
  const findings = paths.filter((path) => LOCAL_FILES.test(path)).map((path) => `${path}: local settings file staged`)
  let file = ""
  let line = 0
  for (const text of diff.split("\n")) {
    if (text.startsWith("+++ ")) file = text.replace(/^\+\+\+ (b\/)?/, "")
    else if (text.startsWith("@@")) line = Number(text.match(/\+(\d+)/)?.[1] ?? 0)
    else if (text.startsWith("+")) {
      for (const [kind, pattern] of LEAKS) if (pattern.test(text)) findings.push(`${file}:${line}: ${kind}`)
      line++
    }
  }
  return findings
}

export const stagedCheck = () =>
  stagedFindings(
    git(["diff", "--cached", "-U0", "--no-color"]),
    git(["diff", "--cached", "--name-only"]).split("\n").filter(Boolean),
  )

// PRD ID registry checks (errors): IDs are never reused, so every number up to the registry's highest
// must still exist (retired ones as tombstones), and nothing may exceed it.
export function prdErrors(root = ROOT): string[] {
  const errors: string[] = []
  const readme = read(join(root, "prd", "README.md"))
  if (!readme) return []
  const registry = [...readme.matchAll(/^\|\s*\[([^\]]+\.md)\]\([^)]*\)\s*\|\s*([A-Z]{2,5})\s*\|.*\|\s*([A-Z]{2,5})-(\d{3})\s*\|\s*$/gm)]
  const prefixes = new Set<string>()
  for (const [, file, prefix, highestPrefix, highest] of registry) {
    prefixes.add(prefix!)
    if (highestPrefix !== prefix) errors.push(`prd/README.md: ${prefix} row lists ${highestPrefix}-${highest}`)
    const text = read(join(root, "prd", file!))
    if (!text) {
      errors.push(`prd/${file} is listed in the registry but missing`)
      continue
    }
    const found = [...text.matchAll(/^### ([A-Z]{2,5})-(\d+) · /gm)]
    const numbers = new Map<number, number>()
    for (const [, p, n] of found) {
      if (p !== prefix) {
        errors.push(`prd/${file}: ${p}-${n} doesn't use this file's prefix ${prefix}`)
        continue
      }
      if (n!.length !== 3) errors.push(`prd/${file}: ${p}-${n} is not zero-padded to 3 digits`)
      numbers.set(Number(n), (numbers.get(Number(n)) ?? 0) + 1)
    }
    const max = Number(highest)
    for (const [n, count] of numbers) {
      if (count > 1) errors.push(`prd/${file}: ${prefix}-${String(n).padStart(3, "0")} appears ${count} times`)
      if (n > max) errors.push(`prd/${file}: ${prefix}-${String(n).padStart(3, "0")} is above the registry's ${prefix}-${highest}; update prd/README.md`)
    }
    for (let n = 1; n <= max; n++)
      if (!numbers.has(n))
        errors.push(`prd/${file}: ${prefix}-${String(n).padStart(3, "0")} is missing; retired requirements stay as tombstones`)
  }
  for (const name of readdirSync(join(root, "prd")).filter((f) => f.endsWith(".md") && !f.startsWith("_") && f !== "README.md")) {
    const text = read(join(root, "prd", name))
    for (const [, p] of text.matchAll(/^### ([A-Z]{2,5})-\d+ · /gm))
      if (!prefixes.has(p!)) errors.push(`prd/${name}: prefix ${p} is not in the registry`)
  }
  return errors
}

// Implementation code needs an in-progress task (AGENTS.md → Never); docs, prd/, ADRs, memory and tasks don't.
export function isImplementationPath(path: string): boolean {
  const rel = relative(ROOT, path.startsWith("/") ? path : join(ROOT, path))
  if (rel.startsWith("..")) return false
  return /^(packages|tools)\//.test(rel) && !rel.endsWith(".md")
}

export function taskNudge(path: string): string | undefined {
  if (!isImplementationPath(path) || inProgressTasks().length) return undefined
  return (
    `agent-aloud: editing ${relative(ROOT, path)} with no task file in progress. Create ` +
    `tasks/${nextTaskId()}-<slug>.md from tasks/_TEMPLATE.md with Status: in progress and a dashboard row first (AGENTS.md).`
  )
}

// Implementation files changed (uncommitted) but no in-progress task file updated today.
export function stopReminder(): string | undefined {
  const changed = git(["status", "--porcelain", "--untracked-files=all"])
    .split("\n")
    .map((line) => line.slice(3).trim())
    .filter((path) => path && isImplementationPath(path))
  if (!changed.length) return undefined
  if (inProgressTasks().some((task) => task.updated === today())) return undefined
  return (
    `agent-aloud: implementation files changed (${changed.slice(0, 3).join(", ")}${changed.length > 3 ? ", …" : ""}) ` +
    `but no in-progress task file has Updated: ${today()}. Update its Current state and checklist so another machine can resume.`
  )
}

// What a new session needs first: the dashboard's Now and active tasks, memory titles, lint results.
export function sessionBrief(): string {
  const dashboard = read(join(ROOT, "tasks", "progress.md"))
  const section = (name: string) => dashboard.split(new RegExp(`^## ${name}\\s*$`, "m"))[1]?.split(/^## /m)[0]?.trim() ?? ""
  const memory = lines(read(join(ROOT, "MEMORY.md")))
    .filter((line) => line.startsWith("- ["))
    .map((line) => `  ${line.match(/^- \[([^\]]+)\]/)?.[1]}`)
  const warnings = [...taskWarnings(), ...uncommittedWarnings(), ...prdErrors()]
  return [
    "# agent-aloud session brief",
    "Covers tasks/progress.md and MEMORY.md; read the relevant task file in full, memory files as needed.",
    "",
    "## Now",
    section("Now")
      .split("\n")
      .filter((line) => line.startsWith("- ") || line.startsWith("  "))
      .join("\n") || "(empty)",
    "",
    "## Active tasks",
    section("Active tasks").split("\n").filter((line) => /^\|\s*T-\d{3}/.test(line)).join("\n") || "(none)",
    "",
    "## Memory",
    memory.join("\n") || "(none)",
    "",
    // No next free task ID: it changes with every task, and each change re-sends the whole brief; the
    // task nudge and taskcheck print it when a task is being created.
    warnings.length ? `## Lint\n${warnings.map((w) => `- ${w}`).join("\n")}` : "Lint: clean.",
  ].join("\n")
}

