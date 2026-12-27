# agent-aloud

Reads coding agents' replies aloud with a local Piper voice. OpenCode and Claude Code
(terminal) today; Codex planned (`prd/hosts.md`). Ships as versioned releases.

## Repository shape

- `packages/opencode/`: OpenCode plugin: server `index.ts`, desktop `src/gui.tsx`, RPC `rpc.ts`.
- `packages/claude-code/`: Claude Code mod; only reports what happens, the daemon decides
  (`packages/core/src/session.ts`).
- `packages/core/`: shared by all hosts: settings, text clean-up, and the speech daemon that plays every
  reading (ADR 0010).
- `packages/<host>/`: one package per host.
- `prd/`: requirements. `docs/decisions/`: ADRs. `tasks/`: work tracking. `MEMORY.md` + `memory/`:
  durable facts. `tools/agent-hooks/`: agent hooks and lints.
- Working for an outside contributor: follow `CONTRIBUTING.md` and skip `tasks/`.

## Package manager and pins

- Bun only (`.bun-version`): never npm, pnpm or yarn.
- Pin every dependency exactly; look the version up in the registry, never guess it.
- `@opencode/plugin` matches the targeted OpenCode release; `solid-js` the desktop app's (1.9.x).

## Commands

| Task | Command |
|------|---------|
| All CI checks | `bun run check` (`docs/ci.md`) |
| One test file | `bun test path/to/file.test.ts` |
| Build the OpenCode plugin | `bun --filter agent-aloud-opencode bundle` |
| Claude Code mod checks (need `claude`, not in CI) | `claude plugin validate packages/claude-code`, `claude plugin test packages/claude-code` |
| Task + PRD lint, next free task ID | `bun tools/agent-hooks/taskcheck.ts` |
| Scan staged changes for leaks | `bun tools/agent-hooks/stagedcheck.ts` |

- OpenCode runs `packages/opencode/dist`: rebuild after any change there, and commit it. No script there may be
  named `build`: npm would run it when installing from git.
- After a change in `packages/core`: raise `VERSION` in `src/protocol.ts` and in
  `packages/claude-code/hooks/link.ts`, run `bun run build` and commit
  both `dist` folders with it (installs from GitHub run them; a test compares them), then quit
  OpenCode, run `opencode-cli service stop` and open it again.
- Test without sound: point `piper` in `~/.config/agent-aloud/settings.json` at a stand-in; tell the user
  before playing any test audio. Tests swap the home directory before core settings load: reading them can
  create the file.

## Never

- Commit, push, tag or release unless the user asks in that message.
- Put AI credits in commits, code or docs: no Co-Authored-By agent trailers, "Generated with" lines, or model
  names. AI use is disclosed in the README and, by contributors, in the pull request description.
- Decide for the user: ask about every choice that shapes behavior, settings, copy, names or scope.
- Write implementation code (`packages/**`, `tools/**`) before its task file is `in progress` with a
  dashboard row. Docs, prd/, ADRs, memory and tasks are exempt.
- Write a product rule only in code: it goes to `prd/` first.
- Commit anything personal or machine-local (public repo): home paths (use `~`), user or machine
  names, other private projects, emails, session IDs, tokens, logs, local settings; task owners are
  GitHub handles. Before every commit: `git diff --cached --stat` and the staged scan.

## Branches

- Maintainer work happens on `dev`, never `main`; check `git branch --show-current` first.
- `main` is the default branch and takes contributors' pull requests; `dev` reaches it only by a
  release pull request (`docs/releasing.md`).

## Task flow

1. Plan in the task file.
2. Risky or complex work: an independent plan review by a separate agent; fix its findings.
3. Build.
4. Risky or complex work: an independent code review by a separate agent; fix its findings.
5. Verify: tests for new or changed behavior where feasible; `bun run check` passes; the user checks
   UI changes on screen.
6. Stop and report; commit only when asked.

- Questions to the user: numbered (1, 2, …), options lettered (a, b, …), so answers read "1a, 2b".

## Tasks

- `tasks/progress.md`: dashboard (Now ≤ 8 bullets, replace-only; active table; backlog; deferred;
  notes; ~80 lines).
- `tasks/T-NNN-<slug>.md` from `tasks/_TEMPLATE.md`, ≤ 300 lines: take the ID the lint prints and set
  `Highest task ID` in the dashboard. Status: `planned | in progress | blocked | in review | deferred`.
- One task uncommitted at a time: before new work takes a task or PRD ID, ask the user to commit the
  finished task. Follow-ups once a later task exists are a new task, not a reopen.
- Session start: the brief (agent hooks) covers the dashboard, memory titles and lint; read the
  relevant task file in full, memory files as needed. No brief: read `tasks/progress.md`, `MEMORY.md`.
- Keep Current state and the checklist accurate; bump `Updated` and the dashboard date.
- Ship: `CHANGELOG.md` entry under Unreleased if users notice; durable facts to `memory/`, decisions
  to `docs/decisions/`. Commit the final task file with the work, then delete it and its row in a
  second commit; never delete an uncommitted task file.

## Knowledge

- `memory/<slug>.md`: one durable, non-obvious fact each, indexed in `MEMORY.md` (format there);
  verify against the code before relying on one.
- `prd/<area>.md`: requirement IDs never change or get reused; rules in `prd/README.md`. Cite IDs in
  code comments and commits.
- `docs/decisions/NNNN-<slug>.md`: ADRs, never rewritten; supersede with a new one.

## Commits and releases

- Message: `type(scope): T-NNN summary`. Types: feat, fix, docs, refactor, test, chore. Scopes:
  opencode, core, claude-code, codex, tasks, docs, prd, memory, tools, release.
- One semver version for the repo; tags `vX.Y.Z`; steps in `docs/releasing.md`.

## Comments

- Why, not what; one line beats a paragraph. A short note on each non-trivial feature, export, type
  and config option; no signature restating, banners, commented-out code or narration.
