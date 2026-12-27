# ADR 0010: One speech daemon per user, HTTP over a Unix socket, and a lock on the voice

- **Status**: accepted
- **Date**: 2026-12-27 (T-011)
- **Scope**: `packages/core`; builds ADR 0009. Supersedes ADR 0002 where the OpenCode server owns
  playback, ADR 0006 where the app settings path is OpenCode's, and ADR 0008 where a removed plugin's
  reading ends on its own.

## Context

Several agent tools, each with several processes, share one pair of speakers. The user wants never more
than one voice, whatever happens (READ-034). Claude Code mods can reach a path-based Unix socket over
HTTP and nothing else that is local. Hosts carry their own copy of core, so versions can differ.

Checked: Bun closes a silent response after about 10 s unless `idleTimeout` is 0, and sends headers only
with the first data; Bun started in a project folder runs its `bunfig.toml` preload and loads its `.env`;
OpenCode 2.5.1's binary runs a script as Bun 1.4.4 with `BUN_BE_BUN=1`; `flock --no-fork` leaves the lock
with the program it becomes, and the kernel frees it on SIGKILL.

## Decision

- **One daemon** per user, on a socket in a directory only the user can enter, found by user ID and not by
  environment. `flock` holds a lock for its lifetime. Any host starts it; it exits after 10 idle minutes.
- **The voice has its own lock**, in the home directory, held by `pw-play` itself. The daemon makes order;
  this lock makes overlap impossible, also with a second daemon or a dead one's last sound.
- **A client per host process** sends in order, one request at a time, and never blocks its host. Stop
  overtakes readings that are not sent yet and never starts a daemon.
- **Versions only move forward**: a newer host asks an older daemon to finish and leave; an older host uses
  a newer daemon while the protocol matches. While the old one finishes, every host stays connected to it, so
  Stop reaches all of them. Raise `VERSION` on every change the daemon should pick up.
- **A host that is gone for 5 s loses its readings**; a plugin reload keeps the same client. OpenCode's
  background service outlives its desktop app, so the app's main process holds a connection of its own
  (`presence.ts`); when that goes, the service's readings stop at once. A reloading plugin keeps its old
  connection open for 5 s, so a lost one always means the app is gone. Closing the desktop app also ends a
  reading that came from OpenCode's terminal UI.
- **Settings** are one file for every host, replaced whole by a rename, and never written over when
  unreadable (SET-017).

## Consequences

- Needs `flock` and `setsid` (util-linux, part of every Linux distribution).
- A program that kept the voice lock without ending would silence everything; a stopped player is
  therefore killed hard after 1 s, and a daemon kills a player whose own daemon died (found through
  `/proc/locks`).
- Other speech on the computer (a screen reader, the Claude desktop app's own "Read aloud") is outside the
  lock.
- Revisit if a host can't start a process that outlives it, or another platform lacks `flock`.
