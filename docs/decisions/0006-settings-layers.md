# ADR 0006: Settings in three layers: app file, desktop store, project .speak.jsonc

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: where each setting lives and which one wins

## Context

Settings are read by the server part (reading, speed, voice, mode, interrupt) and by the desktop part
(the two speaker-button switches). The user wanted per-project overrides in a file at the project root
that can hold comments, and app settings that stay editable while a project file wins.

## Decision

- **App settings**: `~/.config/opencode/speak.json`, read on every use, written by `/speak` and the
  Settings page through RPC. Holds voice, paths, speed, mode, interrupt, finishParagraph, openOnly and
  the opted-in projects.
- **Desktop-only switches** (selection and reply speakers): the desktop app's plugin store
  (`Store.global`), because only the windows use them.
- **Project overrides**: `.speak.jsonc` at the project (or worktree) root, parsed with `jsonc-parser`
  3.3.1 (comments and trailing commas allowed), read on every use. Every key is optional and validated
  on its own; a broken file is ignored as a whole.
- Precedence: project file, then app setting. `openOnly` is app-wide only.
- `/speak init` writes a commented template with the values in effect; the button keys are written
  commented out, since the server can't see the desktop store.

## Consequences

- Edits to either file apply on the next use without a reload; the desktop part refreshes project
  overrides on session switch, window focus and every minute.
- Committed `.speak.jsonc` files can carry a voice name that isn't installed on another machine; that key
  then falls back to the app setting.
