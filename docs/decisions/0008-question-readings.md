# ADR 0008: Question readings

- **Status**: accepted
- **Date**: 2026-12-14 (T-004)
- **Scope**: how the agent's questions are read, how speakers know they're the one playing, and what a
  plugin reload does to playback

## Context

OpenCode's question tool creates a form (`form.created`, one field per question) and reports only the
whole set's answer (`form.replied` / `form.cancelled`). The desktop box shows one question at a time;
moving on sends the server nothing. The box, its answers and its question have no plugin hook, only app
markup (`memory/opencode-question-form.md`).

Speaker buttons tracked which one started a reading on the client. Replacing a reading emits
`speaking: false` then `true`, which cleared that tracking, so the pulse was lost whenever a speaker
replaced another reading, the normal case once questions read themselves.

OpenCode reloads the server part when `index.ts` changes; the instance cleanup called `stop()`, and
playback is shared by all instances, so a reload cut readings off mid-sentence.

## Decision

- The server reads the first question on `form.created`, as a new model message, and remembers the open
  form per session (asking and top-level). `form.replied` / `form.cancelled` drop that form's readings,
  waiting or playing, and let the rest play on.
- The desktop part watches the box: a question not yet heard in that session is sent to the server
  (`question` RPC), which reads it at once, tied to the open form. The question on screen when a box
  appears counts as heard, since the server read it.
- Readings carry an optional `key` that the server echoes in its state; a speaker pulses when the state's
  key is its own. The server, not the client, knows what plays.
- Instance cleanup leaves playback alone; the shared player keeps going across reloads.

## Consequences

- Later questions are read only while a desktop window shows the session; the terminal UI gets the first
  question only.
- The watcher and the speakers depend on app markup and must be rechecked after an OpenCode update.
- After a reload, a reading in progress finishes on the old code; the next one uses the new.
- Removing the plugin outright no longer stops a reading in progress; it ends on its own.
