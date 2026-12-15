---
name: claude-code-mod-reading-events
description: Which Claude Code mod events and render sites carry what agent-aloud needs (reply blocks, final answer, questions, visible session), as checked on CLI 2.1.347 and desktop 19.9903.1 (Claude Code 2.1.345).
metadata:
  type: reference
---

Checked in T-010 with a throwaway mod. See [[claude-code-desktop-session-model]].

- `session.append` with `door: "response"`: one row per reply block (`thinking`, `text`,
  `tool_use`), each as it ends; a `text` row followed by a `tool_use` row 0.01–0.2 s later is an
  update. `agentId` is set on subagent rows.
- `turn.complete.answer`: only the final message's text, not text written before tools. `reason`
  `answer|aborted|refusal|error`. A background subagent's report ends the main turn first and comes
  back as a new main turn.
- `tool.call` on `AskUserQuestion`: input has every question, header, options (label with
  "(Recommended)", description), `multiSelect`. Answering settles `await next(e)` with `answers`;
  dismissing never settles it (look for the `tool-result` row and `session.state` leaving
  `waiting`). No event or re-render when the user switches question tabs. A general-purpose
  subagent has no AskUserQuestion tool.
- `command.run` answering `{}`: nothing in the terminal transcript; on desktop the typed `/cmd`
  line still shows and is stored as a local command. `prompt.submit` doesn't fire for a registered
  command. A text answer is stored as a `local_command` row.
- `AssistantMessage` render `requestId` is `<message id>-t<n>`; `onScreen` absent on desktop and
  the terminal main screen.
