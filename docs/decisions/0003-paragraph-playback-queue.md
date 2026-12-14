# ADR 0003: One Piper run per paragraph, with a queue and cut-in

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: the player in `packages/opencode/index.ts`

## Context

The user wanted a new model message to stop the current reading either at once or after the current
paragraph (READ-009, READ-010 in `prd/reading.md`), with 500 ms of silence before the new message. A single
Piper process streaming all paragraphs gives no way to know where a paragraph ends in the audio.
Sentence-level stopping was offered (a long-running Piper helper reporting sentence boundaries); the user
chose paragraph level.

## Decision

- A reading is split into paragraphs (one line each); each paragraph is its own Piper → (ffmpeg) →
  pw-play pipeline, started when the previous one exits.
- `say` cuts off at once (explicit requests); `enqueue` waits its turn; `cutIn` drops the rest of the
  current reading, finishes or kills the current paragraph, waits `SWITCH_GAP_MS` (500), then plays the
  new message. Messages arriving meanwhile queue after it.
- `stop()` clears the queue, the pending gap and the current paragraph before killing processes, so a
  killed paragraph never advances.

## Consequences

- About 0.4 s of extra silence between paragraphs while each Piper run loads the voice (accepted by the
  user).
- Measured with a silent stand-in: finish-paragraph on, the new reply started 3.62 s in (paragraph 1
  ended ~3.1 s + 0.5 s); off, at 2.77 s (cut at ~2.3 s + 0.5 s).
- Revisit with a persistent Piper process if the pause bothers users or sentence-level stopping is
  wanted.
