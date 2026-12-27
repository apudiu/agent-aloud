# PRD · Hosts and platforms

Which agent tools and platforms agent-aloud supports.

Related: docs/decisions/0001, 0002

## Requirements

### HOST-001 · OpenCode

agent-aloud shall support OpenCode V2 (2.5.1 or later): automatic reading and `/speak` in the desktop
app and the terminal UI, and the buttons and Settings page in the desktop app.

| Attribute | Value |
|---|---|
| Rationale | The tool the author uses today |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: in daily use in the desktop app; terminal UI not yet tried |

### HOST-002 · Claude Code

agent-aloud shall support Claude Code.

| Attribute | Value |
|---|---|
| Rationale | Planned port; the project is meant for more than one agent tool |
| Priority | Should |
| Status | Approved |
| Source | User, 2026-12-14 |
| Verification | Demonstration: automatic reading, `/speak` and the reply speaker in the desktop app's Code tab and in the terminal (HOST-007) |

### HOST-003 · Codex

agent-aloud shall support Codex.

| Attribute | Value |
|---|---|
| Rationale | Planned port; the project is meant for more than one agent tool |
| Priority | Should |
| Status | Approved |
| Source | User, 2026-12-14 |
| Verification | Demonstration: to be defined when the port is planned |

### HOST-004 · Not tied to one host

agent-aloud's name and packaging shall not be tied to any one agent tool.

| Attribute | Value |
|---|---|
| Rationale | More hosts are planned |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Inspection: repo name and layout (`packages/<host>`) |

### HOST-005 · Platform

agent-aloud shall run on Linux with PipeWire, needing Python 3 for Piper and `ffmpeg` only for speeds
above 2x.

| Attribute | Value |
|---|---|
| Rationale | The author's platform; other platforms need another audio player |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-14 |
| Verification | Demonstration: Ubuntu 26.04 with PipeWire 1.6.2 |

### HOST-006 · Open source

agent-aloud shall be public on GitHub under the MIT license.

| Attribute | Value |
|---|---|
| Rationale | For anyone to use |
| Priority | Must |
| Status | Approved |
| Source | User, 2026-12-14 |
| Verification | Inspection: LICENSE and a public repository with the code pushed |

### HOST-007 · Claude Code version and sessions

agent-aloud shall support Claude Code 2.1.345 or later in local sessions of the Claude desktop app's
Code tab and in the terminal.

| Attribute | Value |
|---|---|
| Rationale | The mod API it uses was checked on 2.1.345 (desktop) and 2.1.347 (terminal); cloud, SSH and WSL sessions don't run a mod installed on this machine |
| Priority | Must |
| Status | Approved |
| Source | User, 2026-12-15, T-010 |
| Verification | Demonstration: claude-desktop 19.9903.1 with Claude Code 2.1.345, and the terminal on 2.1.347 |

### HOST-008 · Bun missing in Claude Code

If Bun isn't installed, then agent-aloud shall say so in a short message on screen in Claude Code.

| Attribute | Value |
|---|---|
| Rationale | Bun runs the speech daemon, and without it nothing is read |
| Priority | Must |
| Status | Implemented |
| Source | User, 2026-12-27, T-012 |
| Verification | Demonstration: a session started without Bun shows the message |

### HOST-009 · Install as a Claude Code plugin

agent-aloud shall be installable in Claude Code from its GitHub repository with one `/plugin install` command,
with no settings to edit and nothing to build.

| Attribute | Value |
|---|---|
| Rationale | It's how other Claude Code plugins are installed, updated and removed |
| Priority | Must |
| Status | Verified |
| Source | User, 2026-12-27, T-013 |
| Verification | Test: the committed daemon matches the source; demonstration: an install from the repository reads a reply |

### HOST-010 · Install as an OpenCode plugin

agent-aloud shall be installable in OpenCode from its GitHub repository with one `opencode plugin add` command,
with no clone, build or settings to edit.

| Attribute | Value |
|---|---|
| Rationale | People should be able to install it without a development setup |
| Priority | Must |
| Status | Approved |
| Source | User, 2026-12-27, T-014 |
| Verification | Test: the committed build matches the source; demonstration: an install from the repository reads a reply |
