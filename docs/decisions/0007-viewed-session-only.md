# ADR 0007: Only the viewed session reads automatically, via window reports

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: the `openOnly` setting

## Context

Background sessions (other tabs, sessions created through the API by tools or tests) were heard reading
aloud, with no reading shown on the visible session's speaker. The user asked that only the session on
screen speaks. The server doesn't know which session a window shows.

## Decision

- Each desktop window reports the session it is showing (`openSessions` RPC: a random window ID and the
  current session ID) on every change, every 60 s, and with an empty list when it closes.
- The server treats a window silent for 120 s as closed, and reads automatically only for sessions some
  window reports, while `openOnly` is on (the default).
- The header speaker shows any reading from any session, so one click always stops it.

## Consequences

- With `openOnly` on, the terminal UI never reads automatically; the setting turns it off.
- After a server restart, automatic reading waits for the next window report (up to 60 s).
- A reading already playing continues after switching tabs.
