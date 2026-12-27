# Progress dashboard

Where things stand and what's next. Rules: `AGENTS.md` → Tasks. Lint and next free ID:
`bun tools/agent-hooks/taskcheck.ts`. Cap ~80 lines; shipped work goes to `CHANGELOG.md`, never here.

_Last updated: 2026-12-27_

Highest task ID: T-010 (bump it when you take an ID; the lint reads it)

## Now

Replace-only snapshot, at most 8 bullets.

- OpenCode plugin (`packages/opencode`) works on the author's machine: auto reading in 3 modes, speaker
  buttons, speed presets 1–4x, interrupt + finish-paragraph settings, `.speak.jsonc` overrides,
  question readouts and announcements, `/speak reset`, a secondary voice and speed for updates.
- Work on `dev`; `main` is the default branch (contributors' pull requests) and gets `dev` at releases.
  CI (`check`) + a review are required on `main` (maintainer bypass); `dev` blocks force push and delete.
- No release yet; the first will be v0.5.0.
- Next host ports: Claude Code, then Codex (`prd/hosts.md`).

## Active tasks

| ID | Task | Status | Owner | File |
|----|------|--------|-------|------|
| T-010 | Claude Code port: feasibility pass and hands-on checks | in progress | @apudiu | [T-010-claude-code-port.md](./T-010-claude-code-port.md) |

## Planned (backlog, ordered)

- [ ] Shared speech core (`packages/core`): a local speech daemon owning Piper, the queue, stop
  rules and the shared settings file, used by all sessions and hosts; OpenCode moves onto it
  (ADR 0009, SET-015, SET-016).
- [ ] Claude Code support (`packages/claude-code`): a mod (ADR 0009), terminal first. Before building
  READ-032, check whether opening a session in the agent view raises `session.attach` and whether
  terminal focus is reported.
- [ ] Claude Code desktop extras: right-click "Read aloud" (CTL-017), hover-only speaker (CTL-016).
- [ ] Codex support (`packages/codex`).

## Deferred

| Task | Why | Resume trigger | File |
|------|-----|----------------|------|

## Notes

Transient cross-task warnings only; durable facts go to `memory/`.

- none
