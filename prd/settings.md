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

### SET-010 · Voice settings

agent-aloud shall offer "Primary voice" and "Secondary voice" on the Speech settings page, each listing
the voices installed in the voices folder, the secondary one with "Same as primary" first and selected
by default; when the user picks the secondary voice as the primary, the secondary shall become "Same as
primary".

| Attribute | Value |
|---|---|
| Rationale | Picking a voice shouldn't need editing a file or knowing exact voice names |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Demonstration: the user picked both voices on the page and heard the next reading change |

### SET-011 · Getting more voices

agent-aloud shall show on the Speech settings page how to download more Piper voices into the voices
folder, with a link to https://rhasspy.github.io/piper-samples/ to hear voices and find their names.

| Attribute | Value |
|---|---|
| Rationale | Only one voice comes installed; users need to know where others come from |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-009 |
| Verification | Demonstration: checked on screen by the user |

### SET-012 · Secondary voice key

agent-aloud shall read the optional key `secondaryVoice` from the project file and the app settings
file, overriding the secondary voice as SET-003 does for other keys, with `""` meaning "same as
primary".

| Attribute | Value |
|---|---|
| Rationale | Same control per project as the primary `voice` key |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: the project RPC returned an installed voice and `""`, and dropped an uninstalled voice |

### SET-013 · Secondary speed setting

agent-aloud shall offer "Secondary voice speed" on the Speech settings page under "Secondary voice",
with "Same as primary" first and selected by default and then the speed presets, and shall name the
existing speed row "Primary voice speed" and show it under "Primary voice".

| Attribute | Value |
|---|---|
| Rationale | Matching the two voices' pace should be one choice on the page |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-14, T-009 |
| Verification | Demonstration: the user picked a secondary speed on the page and heard the next update change |

### SET-014 · Secondary speed key

agent-aloud shall read the optional key `secondarySpeed`, one of the speed presets, from the project
file and the app settings file, overriding the secondary speed as SET-003 does for other keys;
`/speak speed` shall keep setting the primary speed only.

| Attribute | Value |
|---|---|
| Rationale | Same control per project as `speed` |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14, T-009 |
| Verification | Test: the project RPC returned a valid preset and dropped an invalid one |

### SET-015 · One settings file for all hosts

agent-aloud shall keep its app settings in `~/.config/agent-aloud/settings.json`, one file for every
host.

| Attribute | Value |
|---|---|
| Rationale | The user wants one set of settings whichever agent tool reads (T-010) |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-15, T-010 |
| Verification | Inspection: OpenCode and Claude Code read and write the same file |

### SET-016 · Settings carried over once

When agent-aloud finds no `~/.config/agent-aloud/settings.json` and `~/.config/opencode/speak.json`
exists, agent-aloud shall create the new file from it once and leave the old file unchanged.

| Attribute | Value |
|---|---|
| Rationale | Existing OpenCode users keep their settings without doing anything |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-15, T-010 |
| Verification | Test: a stand-in old file is carried over once and left as it was |

### SET-017 · Unreadable settings file

If the app settings file exists but can't be parsed, then agent-aloud shall leave it as it is, use the
defaults, and answer a `/speak` action or a Settings page change that saves a setting by saying "The
settings file can't be read, so nothing was saved."

| Attribute | Value |
|---|---|
| Rationale | Saving over it would lose what it holds, the opted-in projects included |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-011 |
| Verification | Test: each saving action with a broken file leaves it unchanged and says so |

### SET-018 · Claude Code speaker switches

agent-aloud shall keep the switches for the speaker under replies (CTL-016) and the question speaker
(CTL-018) in Claude Code apart from OpenCode's, on by default, overridden by the project file keys
`replyButton` and `answerButton`.

| Attribute | Value |
|---|---|
| Rationale | OpenCode keeps its switches inside its desktop app |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-012 |
| Verification | Test: each switch and its project key take effect; `/speak reset` turns both on |

### SET-019 · Streaming read

agent-aloud shall offer an app setting named "Streaming read", on by default, in OpenCode's Settings page and
Claude Code's pane, that turns reading a message while it is written (READ-042) on and off; off, a message is read
once it is finished. Its description shall say what it does to the voices: "Starts speaking as soon as a message's
second paragraph begins, instead of when the message is finished. A progress update read this way starts in the
primary voice and changes to the secondary one at its next paragraph. Works when every message is read." The pane
has one line for it: "Starts mid-message, in the primary voice."

| Attribute | Value |
|---|---|
| Rationale | Some prefer a message without pauses, or every update in the secondary voice |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-016 |
| Verification | Test: off waits for the end; default by unit test; demonstration: the switch in both apps |
