# PRD · Controls

Commands, buttons and selection reading.

Related: docs/decisions/0002, 0005; prd/reading.md, prd/settings.md

## Requirements

### CTL-001 · `/speak` holds frequent actions only

agent-aloud shall offer under `/speak` only frequently used actions: `on`, `off`, `again`, `stop`,
`init`, `speed <preset>`, `mode first|full|all`, and bare `/speak` (whether reading is on here).

| Attribute | Value |
|---|---|
| Rationale | Rarely changed settings belong on the Settings page and in the project file |
| Priority | Must |
| Status | Retired: `reset` added (T-006); replaced by CTL-012 |
| Source | User, 2026-12-14 |
| Verification | Inspection: the command's subcommands |

### CTL-002 · Spoken confirmations

When a `/speak` action completes, agent-aloud shall confirm it by voice and add nothing to the chat.

| Attribute | Value |
|---|---|
| Rationale | Plugin commands can't show a message without starting a model turn |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: commands run through the API added no message to the session |

### CTL-003 · Read the last reply again

When the user runs `/speak again`, agent-aloud shall read the whole last reply, cleaned up as in
READ-003, whether or not automatic reading is on for the project.

| Attribute | Value |
|---|---|
| Rationale | Replay on demand, also where automatic reading is off |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: in a project not opted in, the full reply was spoken |

### CTL-004 · Header speaker

agent-aloud shall show a speaker button in the session header that reads the last reply; while anything
is being read the button shall pulse, and clicking it shall stop the reading.

| Attribute | Value |
|---|---|
| Rationale | One visible place to replay and to stop any reading |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: checked on screen by the user |

### CTL-005 · Palette commands

agent-aloud shall offer the palette commands "Read last reply aloud" and "Read selection aloud", each
named "Stop reading" while something is being read, with no default shortcut.

| Attribute | Value |
|---|---|
| Rationale | Keyboard access; the user sets their own shortcut |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14 |
| Verification | Demonstration: not yet checked on screen |

### CTL-006 · Read the selection

When the user runs "Read selection aloud" with text selected, agent-aloud shall read that text.

| Attribute | Value |
|---|---|
| Rationale | Hear one part of a reply |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: the say RPC played the text and reported the reading state |

### CTL-007 · Speaker next to Quote

Where the speaker on text selection is on (the default), when the user selects text in a session,
agent-aloud shall show a speaker right after the app's Quote button that reads the selection, pulses
while reading, and stops on a second click.

| Attribute | Value |
|---|---|
| Rationale | Reading a selection should be one click from where the user already is |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: checked on screen by the user |

### CTL-008 · Speaker next to Copy

Where the speaker under replies is on (the default), agent-aloud shall show a speaker next to each
reply's Copy button that reads that reply, pulses while reading, and stops on a second click.

| Attribute | Value |
|---|---|
| Rationale | Replay any earlier reply, not only the last |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: checked on screen by the user |

### CTL-009 · Create the project file

When the user runs `/speak init` in a project without `.speak.jsonc`, agent-aloud shall create it with
comments and the settings in effect; if the file exists, then agent-aloud shall leave it unchanged and
say so.

| Attribute | Value |
|---|---|
| Rationale | Users shouldn't write the file from scratch or lose their edits |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: file generated and parsed; a second run left an edited file byte-identical |

### CTL-010 · Nothing selected

If the user runs "Read selection aloud" with no text selected, then agent-aloud shall show a short
message asking them to select text first.

| Attribute | Value |
|---|---|
| Rationale | Silence would look like a failure |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14 |
| Verification | Demonstration: not yet checked on screen |

### CTL-011 · Speaker on question answers

Where the speaker on question answers is on (the default), agent-aloud shall show a speaker on each
offered answer of a question that reads the answer's label and description, pulses while reading, and
stops on a second click, without choosing the answer.

| Attribute | Value |
|---|---|
| Rationale | Hear an answer's explanation without reading the box |
| Priority | Must |
| Status | Retired: speaker on the question added (T-004); replaced by CTL-014 |
| Source | User, 2026-12-14, T-004 |
| Verification | Demonstration: not yet checked on screen |

### CTL-012 · `/speak` holds frequent actions only

agent-aloud shall offer under `/speak` only frequently used actions: `on`, `off`, `again`, `stop`,
`init`, `reset`, `speed <preset>`, `mode first|full|all`, and bare `/speak` (whether reading is on here).

| Attribute | Value |
|---|---|
| Rationale | Rarely changed settings belong on the Settings page and in the project file |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14 (CTL-001); `reset`, User, 2026-12-14, T-006 |
| Verification | Inspection: the command's subcommands |

### CTL-013 · Reset settings

When the user runs `/speak reset`, agent-aloud shall set the app settings and the desktop speaker-button
switches to their defaults, keep the projects reading is on for and the Piper paths, leave the project
file unchanged, and say "Settings are back to their defaults.", adding that the project file still
overrides some of them when it sets any.

| Attribute | Value |
|---|---|
| Rationale | One step back to a known state after experimenting with settings |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-006 |
| Verification | Test: reset rewrote the settings file and kept opt-ins; Demonstration: values and switches back to defaults on screen, checked by the user |

### CTL-014 · Speakers on a question

Where the speaker on question answers is on (the default), agent-aloud shall show a speaker next to the
question that reads it with its recommended answers as in READ-025, and a speaker on each offered answer
that reads its label and description; each pulses while reading and stops on a second click, without
choosing an answer.

| Attribute | Value |
|---|---|
| Rationale | Hear a question again, or an answer's explanation, without reading the box |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 (CTL-011); question speaker, User, 2026-12-14, T-004 |
| Verification | Demonstration: question and answer speakers checked on screen by the user; a logged click sent label and description |
