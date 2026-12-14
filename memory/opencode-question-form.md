---
name: opencode-question-form
description: OpenCode's question tool is a form (form.created, metadata.kind "question", one field per question, "(Recommended)" at the end of a label); its box is found by app markup (2.5.1), and answer rows pick on Solid-delegated click/keydown.
metadata:
  type: reference
---

Checked in OpenCode 2.5.1 (CLI and app bundles under `/opt/OpenCode/resources`).

Server side: the question tool calls the form service, so the events are `form.created`
(`data.form`), then `form.replied` or `form.cancelled` (`data.id`, `data.sessionID`). The form has
`title: "Questions"`, `metadata.kind: "question"` and one field per question, keys `q0`, `q1`, …:
`title` is the short header, `description` the question, `options[]` `{ value, label, description }`,
`type` `"string"` or `"multiselect"`. The tool tells the model to put a recommended answer first and end
its label with "(Recommended)"; nothing else marks it. Other forms (MCP elicitation) have another `kind`.

Desktop side: the box is `[data-component=session-question-dock]` (MCP elicitation uses
`session-elicitation-dock`; both wrap a `dock-prompt` with `data-kind=question`). The visible question
is `[data-slot=question-text]`; each answer is a `div[data-slot=question-option]` holding
`[data-slot=option-label]`, `[data-slot=option-description]` and, as a direct child, the number badge
`[data-slot=question-option-shortcut]`; the free-text row has `data-custom=true`. The row picks the
answer through Solid's delegated `click`/`keydown` (listeners on `document`), so a button inside it must
stop propagation. Only one question shows at a time; moving on swaps the box's content, and the server gets no event for
it (only `form.replied` once the whole set is answered), so reading later questions is driven from the
desktop part. Recheck after an app update.
