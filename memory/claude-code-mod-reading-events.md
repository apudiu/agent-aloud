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
  dismissing never settled it on 2.1.347, and does on 2.1.358. No event or re-render when the user switches question tabs. A general-purpose
  subagent has no AskUserQuestion tool.
- `command.run` answering `{}`: nothing in the terminal transcript; on desktop the typed `/cmd`
  line still shows and is stored as a local command. `prompt.submit` doesn't fire for a registered
  command. A text answer is stored as a `local_command` row.
- The `tool_use` row and `tool.call` wait for the tool's whole input, seconds for a long file; the
  `turn.step` stream's `tool` chunk comes 1 ms after the text (2.1.358).
- `/clear` and `/resume` change the session ID in one process with no `session.start`; `session.end` says
  `other` for a closed terminal and for `/tui` alike.
- A press on a drawn `Button` needs the fullscreen screen mode; the default one reports no mouse. Check
  `e.viewport.isFullscreen`.
- In a long or resumed session the render `requestId` has the row's first four groups and the block's number as
  the last (`…-000000000000`): compare the first 24 characters. Short sessions have equal IDs, so test with a
  resumed long one (2.1.358).
- Some updates arrive as a `thinking` block with text and are drawn as an `AssistantMessage` with `isSummary`;
  other thinking isn't drawn, so only the drawing tells them apart. It comes a few ms after the row (2.1.358).
- A broken response is repeated inside one `turn.step`; `engine` chunks come between the attempts, none inside a
  block (2.1.358).
- `AssistantMessage` render `requestId` is the row's `uuid` on 2.1.358 (`<message id>-t<n>` before); `onScreen` absent on desktop and
  the terminal main screen.
