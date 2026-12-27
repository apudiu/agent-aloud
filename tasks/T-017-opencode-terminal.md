# T-017 · OpenCode in the terminal reads by default

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

After `/speak on`, OpenCode in the terminal reads replies with the default settings (READ-044).

## Context

Only the desktop app reports the session on screen, and "Only the session you're viewing" is on by default, so
without the app every session counted as a background one. Confirmed in a sandboxed OpenCode 2.5.1: silent with
the setting on, everything read with it off. The release waits for this.

## Design

- The server keeps the session that got the last prompt while no window was open. A prompt sent with the app open
  doesn't count, so a background session doesn't start to speak once the app quits (READ-035).
- A window that shows no session (the app's home) must count as open: the page reports it with an empty list, and
  says `closed` only when it goes away.

## Plan / Checklist

- [x] Confirm the silence, PRD
- [x] Server, page, tests
- [x] README, CHANGELOG, version 0.5.6
- [x] Silent run in a real terminal session (OpenCode 2.5.1, sandboxed): every message read
- [ ] The user checks by ear (after the release; noted on the dashboard)

## Current state

Built as 0.5.6, checks pass. The user asked for the release right away, so the check by ear comes after it;
READ-044 stays Implemented until then.

Known: with the desktop app open, the terminal stays silent unless the app shows the same session. `opencode run` in
a project with reading on is read too; it looks like any other prompt.

## Decisions (task-local)

- User, 2026-12-27: with no desktop app open, read the session that got the last prompt.

## Blockers / open questions

- none

## Verification

- `bun run check`; a sandboxed terminal session with the default settings is read.

## Key files

- `packages/opencode/index.ts`, `rpc.ts`, `src/gui.tsx`
