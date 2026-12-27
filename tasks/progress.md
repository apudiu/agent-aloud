# Progress dashboard

Where things stand and what's next. Rules: `AGENTS.md` → Tasks. Lint and next free ID:
`bun tools/agent-hooks/taskcheck.ts`. Cap ~80 lines; shipped work goes to `CHANGELOG.md`, never here.

_Last updated: 2026-12-27_

Highest task ID: T-017 (bump it when you take an ID; the lint reads it)

## Now

Replace-only snapshot, at most 8 bullets.

- OpenCode plugin (`packages/opencode`) works on the author's machine: auto reading in 3 modes, speaker
  buttons, speed presets 1–4x, interrupt + finish-paragraph settings, `.speak.jsonc` overrides,
  question readouts and announcements, `/speak reset`, a secondary voice and speed for updates.
- Work on `dev`; `main` is the default branch (contributors' pull requests) and gets `dev` at releases.
  CI (`check`) + a review are required on `main` (maintainer bypass); `dev` blocks force push and delete.
- No release yet; the first will be v0.5.6.
- One speech daemon (`packages/core`, ADR 0010) plays for all hosts, one voice at a time.
- Claude Code mod (`packages/claude-code`) works in the terminal: reading, `/speak`, settings pane, speakers in
  fullscreen mode, several tabs. Untested: background sessions, `/resume`, Remote Control prompts.
- Both plugins install from GitHub with one line, running committed builds.
- Release v0.5.6 is on hold until the user says so. Before it: OpenCode in the terminal reads nothing
  by default (T-017). After it: the Claude Code desktop extras, then Codex.

## Active tasks

| ID | Task | Status | Owner | File |
|----|------|--------|-------|------|
| T-017 | OpenCode in the terminal reads by default | in progress | @apudiu | [T-017-opencode-terminal.md](./T-017-opencode-terminal.md) |

## Planned (backlog, ordered)

- [ ] Claude Code desktop extras: right-click "Read aloud" (CTL-017), hover-only speaker (CTL-016).
- [ ] Codex support (`packages/codex`).

## Deferred

| Task | Why | Resume trigger | File |
|------|-----|----------------|------|

## Notes

Transient cross-task warnings only; durable facts go to `memory/`.

- none
