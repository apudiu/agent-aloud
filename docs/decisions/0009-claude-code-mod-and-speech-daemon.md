# ADR 0009: Claude Code through a mod, playback in a shared speech daemon

- **Status**: accepted
- **Date**: 2026-12-15 (T-010)
- **Scope**: how agent-aloud reaches Claude Code (desktop Code tab and CLI) and where audio plays

## Context

Claude Code offers two ways in. Classic settings hooks (`Stop`, `UserPromptSubmit`, PreToolUse on
`AskUserQuestion`, `MessageDisplay`) are documented, stable and run in desktop local sessions too,
but draw nothing. A mod (a plugin whose hooks module runs inside Claude Code) gets the same events
and more (`session.append` per reply block, `turn.complete`, `session.attach/detach`) and can draw
in the desktop Code tab and the terminal: a button under each reply, a right-click row, a button
above the question dialog, a docked pane. Mods need Claude Code 2.1.287 or later (desktop 2.1.286),
are not sandboxed, change between builds, and Anthropic can switch installed mods off remotely.

Every Claude Code session, each desktop tab included, is its own process, and a mod's child
processes end when the mod reloads or the session exits. Playing audio inside each session would let
two sessions talk over each other (READ-006) and cut readings at every reload (READ-019).

Checked in T-010: a mod started a daemon with `sh -c 'setsid -f … > log 2>&1 < /dev/null'`; it
outlived five sessions and a mod hot reload, and the mod reached it with `$.http.fetch` over a Unix
socket with no prompt.

## Decision

- The Claude Code port is a mod (`packages/claude-code`), chosen by the user for the desktop UI.
- Playback, the queue and the stop rules move to a shared speech daemon (`packages/core`) that owns
  Piper and the player for all sessions, reached over a Unix socket; the mod starts it when it
  doesn't answer.
- Classic settings hooks are not used.

## Consequences

- One voice across sessions and readings that survive reloads, as on OpenCode; OpenCode and Codex
  can move to the same daemon later.
- The port needs a minimum Claude Code version and a check after Claude Code updates; if mods are
  switched off remotely, nothing reads.
- The daemon's lifetime, socket path and stale-socket cleanup become our job.
- Revisit if mods lose `$.process` or `$.http.fetch` over a socket, or if Claude Code adds a
  documented speech hook.
