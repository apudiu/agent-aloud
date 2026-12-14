# T-008 · Lower per-request and per-commit token use

Status: in review
Owner: @apudiu
Started: 2026-12-14 · Updated: 2026-12-14
Dashboard: [progress.md](./progress.md)

## Goal

Agents in this repo load less on every request and read less per commit, with the same rules.

## Context

Audit (2026-12-14): `AGENTS.md` was 109 lines (~1,500 tokens, every request); the session brief told
agents to read `tasks/progress.md` and `MEMORY.md` in full though it already shows their Now, tasks and
memory titles; the brief's volatile "Next free task ID" made it change often, and each change adds a
full copy to the conversation; "check `git diff --cached`" meant reading whole staged diffs (up to ~800
lines here).

## Plan / Checklist

- [x] `tools/agent-hooks/stagedcheck.ts` + `stagedFindings()` in `lib.ts`: scan added lines of the staged
      diff for home paths, emails, session IDs, tokens, AI trailers, and staged local settings files
- [x] Brief: no "read in full" line, no "Next free task ID"
- [x] `AGENTS.md` trimmed (97 lines); memory file format moved to `MEMORY.md`
- [x] Tests; `tools/agent-hooks/README.md`; `bun run check`

## Current state

Built; `bun run check` passes (47 tests); `stagedcheck` clean on this task's staged changes and flags
planted leaks. `AGENTS.md` 109 → 97 lines, 5,992 → 5,055 chars (~230 tokens less per request); the
brief no longer sends agents to read two files in full and no longer changes with every task ID.
Waiting for the user; not committed.

## Decisions (task-local)

- User, 2026-12-14: apply all four audit fixes.

## Blockers / open questions

- none

## Verification

- `bun test tools/agent-hooks/lib.test.ts`; `bun tools/agent-hooks/stagedcheck.ts` clean on a staged
  change, and flags a planted home path.

## Key files

- `tools/agent-hooks/lib.ts`, `tools/agent-hooks/stagedcheck.ts`, `AGENTS.md`, `MEMORY.md`
