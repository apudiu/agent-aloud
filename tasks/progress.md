# Progress dashboard

Where things stand and what's next. Rules: `AGENTS.md` → Tasks. Lint and next free ID:
`bun tools/agent-hooks/taskcheck.ts`. Cap ~80 lines; shipped work goes to `CHANGELOG.md`, never here.

_Last updated: 2026-12-14_

Highest task ID: T-009 (bump it when you take an ID; the lint reads it)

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
| T-009 | Secondary voice for progress updates | in review | @apudiu | [T-009-update-voice.md](./T-009-update-voice.md) |

## Planned (backlog, ordered)

- [ ] Claude Code support (`packages/claude-code`).
- [ ] Codex support (`packages/codex`).
- [ ] Shared speech core (`packages/core`), **proposed, not decided**: a local speech service owning Piper,
  the queue and stop rules, so hosts that start one process per event (Claude Code hooks, Codex notify)
  can use it. Decide when the first port starts.

## Deferred

| Task | Why | Resume trigger | File |
|------|-----|----------------|------|
| T-001 | Repo conventions done; only the Claude Code hooks check is left (user 2026-12-14: OpenCode only for now) | Claude Code work starts | [T-001-repo-conventions.md](./T-001-repo-conventions.md) |

## Notes

Transient cross-task warnings only; durable facts go to `memory/`.

- none
