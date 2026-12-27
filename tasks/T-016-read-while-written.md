# T-016 · Read a message while it is written

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

A long reply starts sounding while the model still writes it, in Claude Code and OpenCode (READ-042, SET-019).

## Context

Today a message is read when it is finished. Hosts can see it grow: Claude Code's `turn.step` stream has `text`
chunks (`index` = content block), OpenCode has the live-only event `session.text.delta` (`assistantMessageID`,
`ordinal`, `delta`). The voice depends on what follows a message (READ-026), unknown while it is written; the
second paragraph decides instead. READ-034 (one voice, whatever happens) must hold.

## Design

ADRs 0011 and 0012. Setting: `streaming` (default true) in `settings.json`, `effective()`, `settingsView()`,
`changeSetting()`, OpenCode's page and RPC, the pane; for the app, not per project. `VERSION` 8, version 0.5.4.

## Plan / Checklist

- [x] PRD, plan
- [x] Independent plan review; fix findings
- [x] Player, protocol, daemon, client, tests
- [x] `session.ts`, setting, tests
- [x] Claude Code mod, tests
- [x] OpenCode server and page, tests
- [x] README, CHANGELOG, ADR
- [x] Silent runs in real sessions of both apps, with a slow model stand-in
- [x] Independent code review; fix findings
- [ ] `bun run check`; the user checks by ear

## Current state

Built, reviewed, run silently in both apps. Updates that Claude Code marks "summary" are read too (READ-043).
Next: the user checks by ear.

## Decisions (task-local)

- User, 2026-12-27: start when the second paragraph begins; only in the mode `all`; in both apps; a setting to turn
  it off, on by default, named "Streaming read", its description telling the effect on the voices (SET-019).
- User, 2026-12-27: a long update starts in the primary voice and changes to the secondary one at the next paragraph
  (ADR 0012).

## Blockers / open questions

- none

## Verification

- `bun run check`, the mod's tests, silent runs; the user hears a long reply start early in both apps.

## Key files

- `packages/core/src/{player,session,daemon,client,protocol,settings,commands}.ts`
- `packages/claude-code/hooks/{register.tsx,link.ts,settings.ts}`, `packages/opencode/index.ts`, `src/gui.tsx`
