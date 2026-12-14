---
name: opencode-update-or-final
description: Telling an update from the final reply in OpenCode 2.5.1: by the next tool.input.started (name "question" or not) or step.ended's finish; reply parts in the app are `<messageID>:text:<n>`, n counting text contents only.
metadata:
  type: reference
---

Checked in OpenCode 2.5.1 (`@opencode/schema` event manifest, the app bundle, and stored sessions).

- One step is one assistant message (`assistantMessageID`). `session.step.ended` carries `finish`
  (`stop`, `tool-calls`, `length`, `content-filter`, `error`, `unknown`); the stored message has the
  same `finish`.
- `session.text.started`/`ended` carry `ordinal`, the content index across all of the message's parts
  (reasoning, text, tool), not a text count. `session.tool.input.started` carries the tool `name` but no
  ordinal. The question tool is named `question`.
- In stored sessions a message's text always came before its tools (0 of 1,635 messages otherwise);
  shapes were `reasoning*, text?, tool*`.
- The desktop timeline names a text part `${message.id}:text:${n}` with `n` counting only text contents
  (`data-timeline-part-id`); tools use their own `content.id`, user text is `:text:0`, reasoning
  `:reasoning:n`. Session context text contents have no `id`, so match them by position.
- The server plugin's session API has `context` but not `message`, so asked-for readings classify from
  `ctx.session.context`.

Related: [[opencode-session-events-for-reading]], [[opencode-copy-quote-markup]].
