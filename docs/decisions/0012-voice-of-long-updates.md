# ADR 0012: the voice of an update read while it is written

- **Status**: accepted
- **Date**: 2026-12-27 (T-016)
- **Scope**: the voice of streamed messages; adds to ADR 0011

## Context

The user wants only final messages and questions in the primary voice. A message read while it is written
(ADR 0011) starts before anyone can know what it is, and about 2% of the updates have a second paragraph. Waiting
for the end of every message would keep the voices apart, and end streaming.

## Decision

The reading starts in the primary voice. When the agent's next action shows that the message is an update, the
finished message is sent once more with the secondary voice, which the player uses from the next paragraph on. It
never changes the voice inside a paragraph.

## Consequences

- The first paragraph of a long update is in the primary voice, and more of them if the model writes slowly.
- ADR 0011's "an update with several paragraphs is read in the primary voice" no longer holds.
