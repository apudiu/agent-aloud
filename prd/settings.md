# PRD · Settings

App settings, the per-project file, and which one wins.

Related: docs/decisions/0006, 0007; prd/reading.md, prd/controls.md

## Requirements

### SET-001 · Speech settings page

agent-aloud shall provide a "Speech" settings page in the desktop app with: read-aloud mode, what stops
reading, finish the paragraph first, speed, only the session you're viewing, speaker on text selection,
and speaker under replies.

| Attribute | Value |
|---|---|
| Rationale | One place to see and change everything |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: the user changed settings on the page |

### SET-002 · Project file

agent-aloud shall read per-project overrides from `.speak.jsonc` at the project root, a JSON file that
allows comments, with the optional keys `enabled`, `mode`, `interrupt`, `finishParagraph`, `speed`,
`voice`, `selectionButton` and `replyButton`.

| Attribute | Value |
|---|---|
| Rationale | Projects differ; comments explain the choices to others |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: a commented file returned its values through the project RPC |

### SET-003 · Project file wins

agent-aloud shall apply a project file's value over the app setting for that project while keeping the
app setting editable; when a `/speak` change is overridden by the file, agent-aloud shall say so.

| Attribute | Value |
|---|---|
| Rationale | The project's choice is deliberate; the app setting still serves other projects |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14 |
| Verification | Test: precedence checked through the project RPC; the spoken override note not yet tested |

### SET-004 · Bad values

If a project file value is invalid, then agent-aloud shall ignore that key only; if the file doesn't
parse, then agent-aloud shall ignore the whole file and use the app settings.

| Attribute | Value |
|---|---|
| Rationale | One mistake shouldn't break or silence everything |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: invalid values kept only the valid key; a syntax error returned no overrides |

### SET-005 · Viewed-session setting is app-wide

agent-aloud shall keep "only the session you're viewing" as an app-wide setting, not in the project
file.

| Attribute | Value |
|---|---|
| Rationale | It's about the user's screen, not the project |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Inspection: not among the project file keys |

### SET-006 · No reload needed

When a setting changes, agent-aloud shall apply it from the next reading without a reload.

| Attribute | Value |
|---|---|
| Rationale | Trying settings should be quick |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Test: file and Settings page edits applied to the next reading |

### SET-007 · Project file lives with the project

agent-aloud shall read the project file from the project's root, so it can be committed and shared with
the project's repository.

| Attribute | Value |
|---|---|
| Rationale | The user chose to commit their project's file |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Inspection: read from the project root; worktrees use their own checkout |

### SET-008 · Answer speaker switch

agent-aloud shall offer "Speaker on question answers" on the Speech settings page, on by default, and the
project file key `answerButton` to override it.

| Attribute | Value |
|---|---|
| Rationale | Same control as the other speaker buttons |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-004 |
| Verification | Demonstration: not yet checked on screen |

### SET-009 · Announce switch

agent-aloud shall offer "Announce questions in other sessions" on the Speech settings page, on by
default, as an app-wide setting, not in the project file.

| Attribute | Value |
|---|---|
| Rationale | It's about the user's screen, like SET-005 |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-004 |
| Verification | Demonstration: not yet checked on screen |
