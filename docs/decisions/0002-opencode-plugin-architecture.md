# ADR 0002: OpenCode plugin shape: server owns playback, desktop part talks RPC

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: `packages/opencode`

## Context

OpenCode V2 plugins have a server part (inside the background service: events, commands, RPC), an
optional desktop part (Electron windows: commands, slots, settings pages) and a typed RPC contract
between them. The server loads one instance per open location in a single process, and each instance
sees every session's events, which carry no location ([`memory/opencode-events-carry-no-location.md`](../../memory/opencode-events-carry-no-location.md)).

## Decision

- **The server part owns playback**: event handling, text extraction, the Piper pipeline, the queue
  and stop rules, `/speak`, and settings files. Only it can stop or cut in, so one voice plays at a time.
- **State shared across instances** lives on `globalThis.__speakPlugin` (player, queue, seen event IDs,
  reading state, window reports).
- **Each instance handles only its own project's sessions**, matched by `projectID`, and only top-level
  sessions.
- **The desktop part never plays audio**: it calls the `Speak` RPC (`rpc.ts`: status, stop, say,
  settings getters and setters, project overrides, open-session reports) with the session's location,
  and listens to the `changed` event for the reading state. Replay runs `/speak again` through the API,
  which adds nothing to the session history.
- The plugin is listed in the global `opencode.jsonc` by absolute path, not auto-discovered
  ([`memory/opencode-desktop-loads-gui-from-config-only.md`](../../memory/opencode-desktop-loads-gui-from-config-only.md)).

## Consequences

- Buttons, commands and automatic reading share one player, so stop and cut-in behave the same
  everywhere.
- The design depends on a long-lived server process; hosts that start one process per event
  (Claude Code hooks, Codex notify) need a separate always-running speech service to match it.
