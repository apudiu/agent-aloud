# T-015 · Claude Code: read the selection, explain settings

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

What OpenCode's Speech settings and selection reading offer is there in Claude Code too, before the first release.

## Context

CTL-019, CTL-021. The comparison found one setting missing, the speaker on text selection: a plugin can't draw
beside a selection in the terminal, but `$.ui.selection()` answers the last one in fullscreen mode.

## Plan / Checklist

- [x] PRD
- [x] `/speak selection`, tests
- [x] One line under each setting in the pane, tests
- [x] README, CHANGELOG
- [x] Silent run in a real session: pane at 24 and 45 rows, a selection made with the mouse
- [x] `bun run check`
- [x] CI failed on a race in the daemon tests, not in the daemon; that one and two more fixed
- [x] The user checked the settings pane on screen
- [x] The marketplace lists the plugin by a git source, not a folder path, so Claude Code no longer calls it local
- [ ] The user checks `/speak selection`, "Mark for update" and auto-update

## Current state

Works in real sessions with a silent stand-in voice, in both screen modes. On `dev` as 0.5.1.
Next: the user updates and tries it.

## Decisions (task-local)

- User, 2026-12-27: `/speak selection`, with no on/off setting; one dim line under each setting; the release waits
  until the user says so. The version goes up to 0.5.1, so installed copies update.

- User, 2026-12-27: nothing should mark the plugin as local. A git source names its branch, so a release sets it to
  `main` and back (`docs/releasing.md`).

## Blockers / open questions

- none

## Verification

- `claude plugin test packages/claude-code`; a real session with a stand-in voice.

## Key files

- `packages/claude-code/hooks/register.tsx`, `packages/claude-code/hooks/settings.ts`
