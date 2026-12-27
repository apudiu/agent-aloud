# Progress dashboard

Where things stand and what's next. Rules: `AGENTS.md` → Tasks. Lint and next free ID:
`bun tools/agent-hooks/taskcheck.ts`. Cap ~80 lines; shipped work goes to `CHANGELOG.md`, never here.

_Last updated: 2026-12-27_

Highest task ID: T-013 (bump it when you take an ID; the lint reads it)

## Now

Replace-only snapshot, at most 8 bullets.

- OpenCode plugin (`packages/opencode`) works on the author's machine: auto reading in 3 modes, speaker
  buttons, speed presets 1–4x, interrupt + finish-paragraph settings, `.speak.jsonc` overrides,
  question readouts and announcements, `/speak reset`, a secondary voice and speed for updates.
- Work on `dev`; `main` is the default branch (contributors' pull requests) and gets `dev` at releases.
  CI (`check`) + a review are required on `main` (maintainer bypass); `dev` blocks force push and delete.
- No release yet; the first will be v0.5.0.
- One speech daemon (`packages/core`, ADR 0010) plays for all hosts, one voice at a time.
- Claude Code mod (`packages/claude-code`) works in the terminal: reading, `/speak`, settings pane, speakers in
  fullscreen mode, several tabs. Untested: background sessions, `/resume`, Remote Control prompts.
- Next: OpenCode one-line install, then the Claude Code desktop extras; Codex later.

## Active tasks

| ID | Task | Status | Owner | File |
|----|------|--------|-------|------|
| T-013 | Install as a Claude Code plugin | in progress | @apudiu | [T-013-claude-code-install.md](./T-013-claude-code-install.md) |

## Planned (backlog, ordered)

- [ ] OpenCode one-line install from GitHub (`opencode plugin add`); fails today on `workspace:*` and the unbuilt `dist`.
- [ ] Claude Code desktop extras: right-click "Read aloud" (CTL-017), hover-only speaker (CTL-016).
- [ ] Codex support (`packages/codex`).

## Deferred

| Task | Why | Resume trigger | File |
|------|-----|----------------|------|

## Notes

Transient cross-task warnings only; durable facts go to `memory/`.

- none
