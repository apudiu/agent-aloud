# ADR 0011: reading a message while it is written

- **Status**: accepted
- **Date**: 2026-12-27 (T-016)
- **Scope**: how a growing message reaches the voice (READ-042)

## Context

A message was read once finished, so a long reply stayed silent while the model wrote it. Both hosts show text
as it arrives, but the voice depends on what follows a message (READ-026), hosts and daemon can restart or be
replaced in between, and whatever stops a reading has to stop all of it.

Checked: in 239 messages, 98% of the updates had one paragraph and 98% of the final replies more. Claude Code
repeats a broken response inside the same `turn.step`, with `engine` chunks between the attempts and none inside
a block; its row comes after the last piece, also when interrupted. OpenCode's deltas are live only, and
`session.text.ended` has the whole text.

## Decision

- **The second paragraph decides**: the message then starts in the primary voice.
- **Hosts send the whole text so far**, whenever another paragraph has begun, and once more when it is finished. A
  part lost, repeated or late does no harm.
- **Core cuts it** (`writtenSoFar`), so what is read early is what the finished message would give.
- **The player joins the parts** by the name of their message. A message begins once; after it was stopped, cut off
  or finished, later parts are ignored. The finished text closes it, or else the end of the step or turn, the
  session's next message, or five minutes without text.
- **A daemon making way** takes the rest of a message it began. Later parts say they are later ones, so a new
  daemon doesn't start the message over.

## Consequences

- An update with several paragraphs is read in the primary voice.
- With "Stop reading when" on "never", other readings wait while a message with a long code block is written.
- A broken response that comes out differently the second time is read anew, its beginning included; after Stop it
  stays silent.
- The first update of a running OpenCode to this version ends the reading that plays: the old client is replaced.
- A daemon that crashes in mid-message loses the rest of it, as it loses any reading.
