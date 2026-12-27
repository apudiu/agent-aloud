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
| Status | Retired: its default changed (T-005); replaced by READ-020 |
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
| Status | Retired: one voice across every app, crashes included (T-011); replaced by READ-034 |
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
| Status | Retired: its default changed (T-005); replaced by READ-021 |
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
new message for READ-021.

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
| Status | Retired: its default changed (T-005); replaced by READ-022 |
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

### READ-015 · Questions

Where automatic reading is on, when the agent asks the user a question, agent-aloud shall read the first
question and, if one of its answers is marked "(Recommended)", then "Recommended:" and that answer's
label without the mark, in every reading mode, treating it as a new model message for READ-021.

| Attribute | Value |
|---|---|
| Rationale | A question pauses the work until the user answers; the recommendation is often the answer |
| Priority | Must |
| Status | Retired: later questions and several recommended answers (T-004); replaced by READ-024 |
| Source | User, 2026-12-14, T-004 |
| Verification | Test: text extraction on sample questions; a stand-in reading of a real question |

### READ-016 · Answered questions stop

When the user answers or dismisses a question that is being read, agent-aloud shall stop reading it.

| Attribute | Value |
|---|---|
| Rationale | Once answered, the rest of the question is noise |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-004 |
| Verification | Test: answering during a stand-in reading stopped it |

### READ-017 · Questions in other sessions

Where announcing questions in other sessions is on (the default), when a session in an opted-in project
that is not being read automatically under READ-005 asks the user a question, agent-aloud shall say
"<session title> has a question." ("A session has a question." when untitled) after the current reading
ends, and drop the announcement if the question is answered first.

| Attribute | Value |
|---|---|
| Rationale | A question stalls a session in the background until the user notices it |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-004 |
| Verification | Test: a background session's question queued the announcement after the current reading |

### READ-018 · Subagent questions

When a subagent session asks the user a question in an opted-in project, agent-aloud shall announce it
as in READ-017 with its top-level session's title, whether or not that session is on screen.

| Attribute | Value |
|---|---|
| Rationale | A subagent's question blocks its parent's work; READ-004 keeps its text from being read |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-004 |
| Verification | Test: a subagent's question announced the parent's title |

### READ-019 · Reloads keep reading

When OpenCode reloads agent-aloud, agent-aloud shall keep the current reading and those waiting after
it playing.

| Attribute | Value |
|---|---|
| Rationale | A reload (the plugin edited or updated) cut readings off mid-sentence |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-004 |
| Verification | Test: disposing a plugin instance left the reading playing |

### READ-020 · Reading modes

Where automatic reading is on, agent-aloud shall read in the mode the user selected: `first`, the first
paragraph of the final reply; `full`, the whole final reply; or `all`, every message as soon as it is
written, the final one in full (the default).

| Attribute | Value |
|---|---|
| Rationale | Short replies suit the first paragraph; following long work suits every message |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 (READ-002); default `all`, User, 2026-12-14, T-005 |
| Verification | Test: each mode on a test session; spoken text logged; default by unit test |

### READ-021 · What stops a reading

agent-aloud shall let the user choose what stops a reading in progress: a new model message or the
user's prompt (`both`), only a new model message (`model`, the default), only the user's prompt
(`user`), or nothing (`never`); a new reading that doesn't stop the current one shall wait until it ends.

| Attribute | Value |
|---|---|
| Rationale | Some users want to hear everything, others only the latest |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 (READ-007); default `model`, User, 2026-12-14, T-005 |
| Verification | Test: all four values with a long stand-in reading, a prompt and a reply; default by unit test |

### READ-022 · Finish the paragraph first

When a new model message stops a reading, agent-aloud shall finish the current paragraph and drop the
rest while "finish the paragraph first" is on, stop at once while it is off (the default), and in both
cases start the new message after 500 ms of silence.

| Attribute | Value |
|---|---|
| Rationale | Cutting mid-sentence is jarring; some users prefer it anyway |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 (READ-010); default off, User, 2026-12-14, T-005 |
| Verification | Test: start times measured with a silent stand-in; Demonstration: both settings checked by ear; default by unit test |

### READ-023 · Default speed

agent-aloud shall read at 1.4 times until the user picks another speed.

| Attribute | Value |
|---|---|
| Rationale | The author's listening speed; faster than 1x suits following an agent's work |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-005 |
| Verification | Test: unit test of the defaults |

### READ-024 · Questions

Where automatic reading is on, when the agent asks the user a question, agent-aloud shall read the
question on screen and then "Recommended:" with the labels of all answers marked "(Recommended)",
without the mark, joined as "A, B and C", in every reading mode, treating it as a new model message for
READ-021; when the user moves to a question of the same set not read yet, agent-aloud shall stop what is
playing and read that question the same way.

| Attribute | Value |
|---|---|
| Rationale | A question pauses the work until the user answers; the recommendations are often the answer |
| Priority | Must |
| Status | Retired: recommended answers now read with their descriptions (T-004); replaced by READ-025 |
| Source | User, 2026-12-14 (READ-015); later questions and several recommendations, User, 2026-12-14, T-004 |
| Verification | Test: text built for one, several and no recommendations; moving to a new question read it once; Demonstration: a three-question set checked by ear by the user |

### READ-025 · Questions

Where automatic reading is on, when the agent asks the user a question, agent-aloud shall read the
question on screen and then each answer marked "(Recommended)", without the mark, as its label followed
by its description, the first one preceded by "Recommended:", each as its own paragraph, in every reading
mode, treating it as a new model message for READ-021; when the user moves to a question of the same set
not read yet, agent-aloud shall stop what is playing and read that question the same way.

| Attribute | Value |
|---|---|
| Rationale | A question pauses the work until the user answers; the recommendations and why are often the answer |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 (READ-015, READ-024); descriptions, User, 2026-12-14, T-004 |
| Verification | Test: text built for one, several and no recommendations; Demonstration: one and several recommendations with descriptions, moving on and going back, checked by ear by the user |

### READ-026 · Secondary voice for updates

Where a secondary voice is set, agent-aloud shall read each update in the secondary voice and every
other reading in the primary voice (READ-012), where an update is a model message whose next action is
a tool call other than a question, or that ends a step the agent continues in a new step; where none
is set, everything is read in the primary voice. A message whose reading begins before it is finished
follows READ-042.

| Attribute | Value |
|---|---|
| Rationale | Hearing progress updates and the final reply in different voices tells them apart without looking |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: updates, a final reply, text before a question and a question each read in the expected voice; Demonstration: checked by ear by the user |

### READ-027 · Missing voices

If a voice named in the project file is not installed, then agent-aloud shall use the app setting for
it (SET-004); if the app's secondary voice is not installed, then agent-aloud shall use the primary
voice; if the app's primary voice is not installed, then agent-aloud shall use `en_US-amy-medium`.

| Attribute | Value |
|---|---|
| Rationale | A deleted or mistyped voice shouldn't silence reading |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: a missing secondary and a missing primary voice fell back as stated |

### READ-028 · Asked-for readings match the message

When the user asks for a reading of an update (its speaker under the reply, or a selection that starts
in it), agent-aloud shall read it in the voice READ-026 gives updates.

| Attribute | Value |
|---|---|
| Rationale | The same message should sound the same whether read automatically or on request |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-009 |
| Verification | Demonstration: the speakers under an update and a final reply checked by ear by the user |

### READ-029 · Unclassified messages

If a message's step fails or its turn is interrupted before agent-aloud knows whether the message is an
update, then agent-aloud shall read it in the primary voice, as it would without a secondary voice.

| Attribute | Value |
|---|---|
| Rationale | The message is on screen; without a secondary voice it would already be playing |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: a failed step and an interrupted turn each read the waiting message in the primary voice |

### READ-030 · Classification wait limit

If agent-aloud doesn't know whether a message is an update 3 seconds after the message is written,
then agent-aloud shall read it in the primary voice.

| Attribute | Value |
|---|---|
| Rationale | A missing event shouldn't keep a message from being read |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: a message with no following event was read in the primary voice after 3 seconds |

### READ-031 · Secondary voice speed

Where a secondary voice is in use, agent-aloud shall read updates at the secondary speed the user
picked, or at the primary speed while none is picked.

| Attribute | Value |
|---|---|
| Rationale | Voices differ in pace; one speed for both made one of them too fast or too slow |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: an update read at the secondary speed, and at the primary speed with none picked |

### READ-032 · Viewed session in the Claude Code terminal

While "only the session you're viewing" is on, agent-aloud shall read automatically in the Claude Code
terminal only for the session on screen (the session opened in the agent view, or the running
session in the single view) and, where Claude Code reports whether the terminal has focus, only
while it has focus.

| Attribute | Value |
|---|---|
| Rationale | A terminal has no tabs to report like the desktop app; the user wants the open session, and focus where it can be known |
| Priority | Must |
| Status | Retired: several terminal tabs, and work in other windows (T-012); replaced by READ-037 |
| Source | User, 2026-12-15, T-010 |
| Verification | Demonstration: a session opened in the agent view and one left in the background; focus checked where reported |

### READ-033 · Several questions in Claude Code

Where automatic reading is on, when the agent asks several questions at once in Claude Code,
agent-aloud shall read the first question as in READ-025 and not the later ones.

| Attribute | Value |
|---|---|
| Rationale | Claude Code tells a plugin nothing when the user moves to another question of the dialog (T-010), so READ-025's later questions can't follow the user |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-15, T-010 |
| Verification | Demonstration: a two-question dialog; only the first is read |

### READ-034 · One voice, whatever happens

agent-aloud shall never have more than one of its voices sounding at a time, across all agent tools,
sessions and projects, including after one of its own programs crashes, restarts or is updated.

| Attribute | Value |
|---|---|
| Rationale | The user, 2026-12-27: "under any circumstances there's only one voice speaking"; replaces READ-006 |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-011 |
| Verification | Test: two daemons, and a daemon killed while reading, with stand-in players that record when each sounds |

### READ-035 · OpenCode closes

When OpenCode's desktop app closes, agent-aloud shall stop OpenCode's reading and drop those waiting from
it, within 1 second; when OpenCode ends without a desktop app, within 10 seconds.

| Attribute | Value |
|---|---|
| Rationale | Playback no longer lives inside OpenCode, so it would otherwise read on after the app is gone; the user asked for 1 second or less |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-27, T-011 |
| Verification | Test: an app that closes while its service lives on, and one that comes back at once (READ-019); demonstration in the desktop app |

### READ-036 · Stop everywhere

When the user stops reading in one agent tool, agent-aloud shall stop the current reading and drop
everything waiting to be read, whichever agent tools they come from.

| Attribute | Value |
|---|---|
| Rationale | Stop means silence |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-27, T-011 |
| Verification | Test: a stop from one client reaches messages another holds |

### READ-037 · The last used Claude Code tab

While "only the session you're viewing" is on, agent-aloud shall read automatically, of all Claude Code
terminal sessions, only the one whose terminal tab last had focus, or last got a prompt where the
terminal reports no focus, also while the user is in another program.

| Attribute | Value |
|---|---|
| Rationale | The user runs Claude Code in several terminal tabs, in different projects and in the same one, and listens while working elsewhere; sessions are told apart by session, not by project |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-012 |
| Verification | Test: two sessions in one project and one in another, with focus moving between them and away; demonstration in the user's terminal |

### READ-038 · A Claude Code session closes

When a Claude Code session ends, agent-aloud shall stop its reading and drop those waiting from it, within
1 second.

| Attribute | Value |
|---|---|
| Rationale | Same as OpenCode (READ-035) |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-012 |
| Verification | Test: a session that ends, one that is killed, and one whose mod only reloads, which keeps its reading (READ-019) |

### READ-039 · Leaving a conversation in Claude Code

When the user clears the conversation or resumes another one in a Claude Code session, agent-aloud shall
stop reading that session's messages and drop those waiting from it.

| Attribute | Value |
|---|---|
| Rationale | The conversation being read is no longer on screen |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-012 |
| Verification | Test: a session that leaves its conversation goes silent; another session's reading plays on |

### READ-040 · Prompts from Remote Control

agent-aloud shall treat a prompt the user sends to a Claude Code session through Remote Control as one
typed in its terminal, for READ-021 and READ-037.

| Attribute | Value |
|---|---|
| Rationale | It is the user's own prompt, from their phone or browser |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-27, T-012 |
| Verification | Test: a prompt of that origin is reported as the user's |

### READ-041 · Untitled Claude Code sessions

When agent-aloud announces a question of an untitled Claude Code session (READ-017), agent-aloud shall name
its project's folder in place of the session's title.

| Attribute | Value |
|---|---|
| Rationale | With several tabs open, "A session has a question." doesn't say which |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-012 |
| Verification | Test: an untitled session's question names the folder |

### READ-042 · Reading while a message is written

Where the mode is `all` and streaming read is on (SET-019), when a second paragraph of a model
message begins, agent-aloud shall start reading the message in the primary voice, and read each later paragraph
as it is finished, as one reading: what stops, replaces or follows a reading acts on all of it. Once the message
turns out to be an update (READ-026), agent-aloud shall read its next paragraphs in the secondary voice.

| Attribute | Value |
|---|---|
| Rationale | A long reply is heard while it is written. Its kind isn't known before it ends, but length tells: of 239 messages, 98% of the updates had one paragraph and 98% of the final replies more. An update with several paragraphs therefore starts in the primary voice; the user wants only final messages and questions in it (2026-12-27) |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-016 |
| Verification | Test: start before the end, each paragraph once, stop and replacement in mid-message; demonstration: a long reply in both apps |

### READ-043 · Updates that Claude Code summarizes

When Claude Code shows an update of the running turn that it marks as a summary, agent-aloud shall read it as it
reads any other message; what Claude Code doesn't show as a message, agent-aloud shall not read.

| Attribute | Value |
|---|---|
| Rationale | Claude Code gets some updates as thinking instead of text; 39 of 208 messages in one long session, all silent. Private thinking comes the same way |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-016 |
| Verification | Test: a drawn summary is reported once, thinking that isn't drawn never; demonstration: such an update is heard |

### READ-044 · OpenCode without its desktop app

While "only the session you're viewing" is on and no OpenCode desktop window is open, agent-aloud shall read
automatically, of all OpenCode sessions, only the top-level one that got the last prompt.

| Attribute | Value |
|---|---|
| Rationale | Only the desktop app reports the session on screen (READ-005), so OpenCode in the terminal read nothing with the default settings |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-27, T-017 |
| Verification | Test: with no window, only the last prompted session is read; with a window open, on a session or on none, only what it shows; demonstration: OpenCode in the terminal |
