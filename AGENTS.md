# agent-aloud

Reads coding agents' replies aloud with a local Piper voice. OpenCode today; Claude Code and Codex
planned (`prd/hosts.md`). Users install it, so it ships as versioned releases.

## Repository shape

- `packages/opencode/`: the OpenCode plugin. Server part `index.ts`, desktop part `src/gui.tsx`, RPC
  contract `rpc.ts`.
- `packages/<host>/`: one package per host; shared code goes in `packages/core/` once two hosts need it.
- `prd/`: what the product must do (requirement IDs). `docs/decisions/`: engineering ADRs.
- `tasks/`: work tracking. `MEMORY.md` + `memory/`: durable facts. `tools/agent-hooks/`: agent hooks.
- `CONTRIBUTING.md`: rules for outside contributors, including AI use. Working for an outside
  contributor: follow it and skip `tasks/`.

## Package manager and pins

- Bun only (`.bun-version`, `packageManager`): never npm, pnpm or yarn.
- Pin every dependency exactly; check the registry for the version, never guess it.
- `@opencode/plugin` matches the OpenCode release we target; `solid-js` matches the version the
  OpenCode desktop app ships (1.9.x).

## Commands

| Task | Command |
|------|---------|
| Install | `bun install` |
| All CI checks | `bun run check` (typecheck, test, build, lint; `docs/ci.md`) |
| Type check | `bun run typecheck` |
| Unit tests | `bun test` (`bun test path/to/file.test.ts` for one file) |
| Build everything | `bun run build` |
| Build the OpenCode desktop part | `bun --filter agent-aloud-opencode build` |
| Task + PRD lint, next free ID | `bun tools/agent-hooks/taskcheck.ts` (hooks: `tools/agent-hooks/README.md`) |

- OpenCode reloads the server part when `index.ts` changes; rebuild after editing `src/gui.tsx`.
- Test without sound by pointing `piper` in `~/.config/opencode/speak.json` at a stand-in script; never
  play test audio without telling the user first.

## Never

- Commit, push, tag or release unless the user asks in that message. No automatic commits or pushes.
- Leave AI-tool traces: no Co-Authored-By agent trailers, "Generated with" lines, or model or agent
  names in commits, code or docs (`CLAUDE.md` as a filename is fine).
- Decide for the user: ask about every choice that shapes behavior, settings, copy, names or scope.
- Write implementation code (`packages/**`, `tools/**`) before its task file exists with
  `Status: in progress` and a dashboard row. Docs, prd/, ADR, memory and task edits are exempt.
- Write a product rule only in code: it goes to `prd/` first.
- Commit anything personal or machine-local: this repo is public. No home paths (use `~`), user or
  machine names, other private projects, emails, session IDs, tokens, logs or local settings
  (`.claude/settings.local.json`, `.env`); task owners are GitHub handles. Check `git diff --cached`
  before every commit.

## Branches

- Maintainer work happens on `dev`; never commit to `main`. Check `git branch --show-current` first.
- `main` is the default branch; outside contributors' pull requests target it. `dev` reaches `main`
  only by a pull request at a release, after merging `main` into `dev` (`docs/releasing.md`).

## Task flow

1. Plan, written to the task file.
2. Risky or complex work only: an independent plan review by a separate agent; fix its findings.
3. Build.
4. Risky or complex work only: an independent code review by a separate agent; fix its findings.
5. Verify: unit tests for new or changed behavior wherever feasible; `bun run check` passes; UI
   changes are checked by the user on screen.
6. Stop and report. Commit only when asked.

Questions to the user, in chat or a question tool: number them (1, 2, …) and letter each one's options
(a, b, …), so the answer can be "1a, 2b".

## Tasks

- `tasks/progress.md`: dashboard (Now snapshot ≤ 8 bullets, replace-only; active table; backlog;
  deferred; notes). Cap ~80 lines.
- `tasks/T-NNN-<slug>.md`: one per task, from `tasks/_TEMPLATE.md`, cap 300 lines. Take the ID the lint
  prints and set `Highest task ID` in the dashboard to it. Status words: `planned | in progress |
  blocked | in review | deferred`.
- One task uncommitted at a time: before new work takes a task or PRD ID while another task's changes
  are uncommitted, ask the user to commit that task first. Follow-up work on a task once a later task
  exists is a new task, not a reopen. Otherwise IDs interleave and the tasks can't be committed apart.
- Session start: read `tasks/progress.md`, `MEMORY.md`, then the relevant task file in full.
- Keep Current state and the checklist accurate; bump `Updated` and the dashboard date.
- Ship: add an entry under Unreleased in `CHANGELOG.md` for user-facing changes, move durable facts to
  `memory/` and decisions to `docs/decisions/`. Then two commits: first the final task file with the
  work, then one that deletes the task file and its row, so git history keeps the file. Never delete a
  task file that was never committed.

## Knowledge

- `MEMORY.md` + `memory/<slug>.md`: one durable, non-obvious fact per file, frontmatter `name`,
  `description`, `metadata.type` (`project` | `reference`); link with `[[slug]]`. Verify against the
  code before relying on one.
- `prd/<area>.md`: requirements (ISO/IEC/IEEE 29148 attributes, EARS wording), IDs `AREA-NNN` never
  changed or reused; retire as tombstones and update the registry. Rules: `prd/README.md`. Cite IDs in
  code comments and commits.
- `docs/decisions/NNNN-<slug>.md`: ADRs, never rewritten; supersede with a new one.

## Commits and releases

- Message: `type(scope): T-NNN summary`. Types: feat, fix, docs, refactor, test, chore. Scopes:
  opencode, core, claude-code, codex, tasks, docs, prd, memory, tools, release.
- One semver version for the whole repo; tags `vX.Y.Z`; steps in `docs/releasing.md`.

## Comments

- Comment the why, not the obvious what; one line beats a paragraph.
- A short note on each non-trivial feature, exported function, type and config option.
- No signature restating, banners, commented-out code or narration.
