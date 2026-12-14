# PRD · Reading

What is read aloud, when, how the text is cleaned up, and what stops it.

Related: docs/decisions/0001, 0003, 0004, 0007; prd/controls.md, prd/settings.md

## Requirements

### READ-001 · Opt in per project

agent-aloud shall not read replies automatically in a project until the user turns reading on for that
project, once.

| Attribute | Value |
|---|---|
| Rationale | Audio nobody asked for is disruptive; the user wanted a one-time opt-in per project |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: a session in a project not opted in finished a reply and nothing was spoken |

### READ-002 · Reading modes

Where automatic reading is on, agent-aloud shall read in the mode the user selected: `first`, the first
paragraph of the final reply (the default); `full`, the whole final reply; or `all`, every message as
soon as it is written, the final one in full.

| Attribute | Value |
|---|---|
| Rationale | Short replies suit the first paragraph; following long work suits every message |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: each mode on a test session; spoken text logged |

### READ-003 · Readable text

When agent-aloud reads a reply, it shall skip code blocks, tables and horizontal rules, read links as
their text and bare URLs as "a link", remove Markdown symbols, end list items and headings as sentences,
and in `first` mode skip headings.

| Attribute | Value |
|---|---|
| Rationale | Code, tables and symbols are noise when heard |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: extraction run on sample replies and a real reply |

### READ-004 · Top-level sessions only

agent-aloud shall read automatically only for top-level sessions, not for subagent sessions or for
turns that failed or were interrupted.

| Attribute | Value |
|---|---|
| Rationale | Subagent output and failed turns aren't replies to the user |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14 |
| Verification | Test: not yet run for subagent sessions |

### READ-005 · Only the viewed session

While "only the session you're viewing" is on (the default), agent-aloud shall read automatically only
for a session shown in a desktop window.

| Attribute | Value |
|---|---|
| Rationale | Background sessions were heard with no visible sign of what was reading |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: a background session finished a reply and nothing was spoken |

### READ-006 · One voice at a time

agent-aloud shall play at most one reading at a time.

| Attribute | Value |
|---|---|
| Rationale | Overlapping voices are unintelligible |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: one player process per reading across all project instances |

### READ-007 · What stops a reading

agent-aloud shall let the user choose what stops a reading in progress: a new model message or the
user's prompt (`both`, the default), only a new model message (`model`), only the user's prompt
(`user`), or nothing (`never`); a new reading that doesn't stop the current one shall wait until it ends.

| Attribute | Value |
|---|---|
| Rationale | Some users want to hear everything, others only the latest |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: all four values with a long stand-in reading, a prompt and a reply |

### READ-008 · Prompt stops at once

When the user sends a prompt and the stop setting includes the user's prompt, agent-aloud shall stop
reading at once.

| Attribute | Value |
|---|---|
| Rationale | A new prompt means the user has moved on |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: reading stopped within 0.4 s of the prompt |

### READ-009 · Every model message counts

agent-aloud shall treat every new model message, including in-between messages of the same turn, as a
new message for READ-007.

| Attribute | Value |
|---|---|
| Rationale | In `all` mode the newest message is what the user wants to hear |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: two messages in one turn, checked by ear by the user |

### READ-010 · Finish the paragraph first

When a new model message stops a reading, agent-aloud shall finish the current paragraph and drop the
rest while "finish the paragraph first" is on (the default), stop at once while it is off, and in both
cases start the new message after 500 ms of silence.

| Attribute | Value |
|---|---|
| Rationale | Cutting mid-sentence is jarring; some users prefer it anyway |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: start times measured with a silent stand-in; Demonstration: both settings checked by ear |

### READ-011 · Speed presets

agent-aloud shall offer the speeds 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3 and 4 times, each playing
at its labelled speed without raising the pitch.

| Attribute | Value |
|---|---|
| Rationale | Experienced listeners want fast speech; labels must mean what they say |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: audio length measured per preset (ADR 0004); above 2x not yet checked by ear |

### READ-012 · Voice

agent-aloud shall use the installed Piper voice the user names, defaulting to `en_US-amy-medium`.

| Attribute | Value |
|---|---|
| Rationale | Voice preference is personal |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14 |
| Verification | Test: only the default voice tried so far |

### READ-013 · Local only

agent-aloud shall synthesize speech on the user's machine and shall not send reply text off it.

| Attribute | Value |
|---|---|
| Rationale | Replies can contain private code; no paid service |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Inspection: no network calls in the speech path |

### READ-014 · Asked-for readings start at once

When the user asks for a reading (a speaker button, a palette command, `/speak again`), agent-aloud
shall start it at once and stop whatever is playing.

| Attribute | Value |
|---|---|
| Rationale | An explicit request outranks automatic reading |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: replay during a reading replaced it |
