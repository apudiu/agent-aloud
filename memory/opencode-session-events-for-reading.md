---
name: opencode-session-events-for-reading
description: Which OpenCode server events drive reading: session.execution.started (a prompt was sent), session.execution.succeeded (a turn finished) and session.text.ended (each text part, with its full text); a command run through the API adds nothing to session history.
metadata:
  type: reference
---

- `session.execution.started`: a turn starts, i.e. the user sent a prompt. Used to stop reading.
- `session.execution.succeeded`: the turn finished; read the last assistant message from
  `ctx.session.context` (array may be under `data`; assistant text parts are `content[].type === "text"`).
- `session.text.ended`: one text part finished streaming; `data.text` is the whole part. Fires for
  in-between messages and the final one, which is how "every message" mode reads live.
- Subagent sessions have `parentID`; skip them.

Running `/speak` through `POST /api/session/<id>/command` adds no user message to the session, so the
desktop buttons trigger commands that way. Plugin `console.error` output does not reach
`~/.local/share/opencode/log/opencode.log`; for debugging, append to a temporary file.
