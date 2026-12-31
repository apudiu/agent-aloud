# agent-aloud

[![CI](https://github.com/apudiu/agent-aloud/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/apudiu/agent-aloud/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/apudiu/agent-aloud)](LICENSE)
[![Version](https://img.shields.io/github/package-json/v/apudiu/agent-aloud)](CHANGELOG.md)
[![Tested with OpenCode 2.5.1](https://img.shields.io/badge/tested%20with-OpenCode%202.5.1-blue)](#tested-with)
[![Tested with Claude Code 2.1.358](https://img.shields.io/badge/tested%20with-Claude%20Code%202.1.358-blue)](#tested-with)
[![Platform: Linux](https://img.shields.io/badge/platform-Linux-lightgrey)](#requirements)
[![Built with Bun](https://img.shields.io/badge/built%20with-Bun-black?logo=bun)](https://bun.sh)

Hear your coding agent's replies read aloud, with a local voice
([Piper](https://github.com/OHF-Voice/piper1-gpl)). Nothing leaves your machine.

Supported today: [OpenCode](https://opencode.ai) V2 (desktop app and terminal UI) and
[Claude Code](https://code.claude.com) in the terminal. Claude Code in the Claude desktop app and Codex are
planned.

## Contents

- [Features](#features)
- [Talk and listen](#talk-and-listen)
- [Requirements](#requirements)
- [Install](#install): [more voices](#more-voices)
- [Usage](#usage): [commands](#commands), [buttons](#buttons), [settings page](#settings-page)
- [Configuration](#configuration): [app settings](#app-settings), [project settings](#project-settings)
- [By design, not a bug](#by-design-not-a-bug)
- [Tested with](#tested-with)
- [Limits](#limits)
- [Contributing](#contributing)
- [Changelog](#changelog)
- [License](#license)

## Features

- Reads replies automatically in the projects you turn it on for: every message as it's written, the
  whole final reply, or its first paragraph.
- Reads the agent's questions with the answers it recommends, each question as you reach it; questions
  in other sessions are announced as "\<session> has a question."
- Speaker buttons in the session header, next to Copy under each reply, next to Quote when you select
  text, and on a question and each of its answers. Click again to stop.
- Speeds from 1x to 4x, timed so each preset plays at that speed.
- Only the session you're viewing speaks; background sessions stay quiet.
- You choose what stops a reading (a new message, your prompt, both or never), and whether a new
  message waits for the current paragraph to finish.
- Per-project overrides in a commented `.speak.jsonc` at the project root.

## Talk and listen

agent-aloud covers listening. For speaking, pair it with a dictation tool: you say your prompt, the
agent works, and you hear its reply, without typing or reading. For example
[Hex](https://anoma.ly/hex/), a free, open-source (MIT) dictation app that runs offline: hold a key,
speak, and it types what you said into the prompt. With both, your voice and the agent's replies never
leave your machine.

> agent-aloud is not affiliated with, partnered with or endorsed by Hex or its makers. It's named here
> only because the author uses it; any dictation tool works the same way.

## Requirements

- Linux with PipeWire (`pw-play`) and util-linux (`flock`, `setsid`; every distribution has it)
- Python 3 with `venv`, for Piper
- `ffmpeg`, only for speeds above 2x
- OpenCode 2.5.1 or later, or Claude Code 2.1.345 or later
- [Bun](https://bun.sh), only for Claude Code, to play the voice

## Install

Install Piper and its voices first, then agent-aloud in each app you use.

### Piper and two voices

```sh
python3 -m venv ~/.local/share/piper/venv
~/.local/share/piper/venv/bin/pip install piper-tts==1.9.1
~/.local/share/piper/venv/bin/python -m piper.download_voices --data-dir ~/.local/share/piper/voices en_US-amy-medium en_GB-southern_english_female-low
```

The first voice, `en_US-amy-medium`, is the default and reads everything. The second is optional: choose it as
**Secondary voice** in the [settings](#settings-page) to hear progress updates in a different voice from final
replies. Each voice is about 60 MB. For others, see [More voices](#more-voices).

### Claude Code

1. Install [Bun](https://bun.sh). There is nothing to build.
2. Type in Claude Code, and confirm when it asks:

   ```text
   /plugin install agent-aloud --marketplace apudiu/agent-aloud
   ```

3. Run `/speak on` to turn reading on for that project.

For automatic updates, run `/plugin`, open the **Marketplaces** tab, select `agent-aloud` and turn on auto-update;
Claude Code leaves it off for most marketplaces. To update now, choose **Update marketplace** there.
Or update or remove it in a shell:

```sh
claude plugin marketplace update agent-aloud && claude plugin update agent-aloud@agent-aloud
claude plugin marketplace remove agent-aloud
```

### OpenCode

1. In a shell (`opencode-cli` comes with the desktop app; with OpenCode in the terminal, use `opencode`):

   ```sh
   /opt/OpenCode/resources/opencode-cli plugin add 'github:apudiu/agent-aloud#main::path:packages/opencode'
   ```

2. Quit OpenCode, stop its background service, which goes on after the app quits, and open OpenCode again:

   ```sh
   /opt/OpenCode/resources/opencode-cli service stop
   ```

3. In a session, run `/speak on` to turn reading on for that project.

OpenCode checks for updates when it starts and once a day, and installs them;
`opencode-cli plugin update` does it now. To remove it, use the command in step 1 with `remove` in place of `add`,
then do step 2 again.

### More voices

1. Listen to the voices at [piper-samples](https://rhasspy.github.io/piper-samples/) and pick one in the language
   your agent replies in. To list every name in a shell:

   ```sh
   ~/.local/share/piper/venv/bin/python -m piper.download_voices
   ```

2. Download it by its full name, `<language>-<name>-<quality>`; several names in one command work too:

   ```sh
   ~/.local/share/piper/venv/bin/python -m piper.download_voices --data-dir ~/.local/share/piper/voices en_US-ryan-medium
   ```

3. Open the [settings](#settings-page) again and choose it as **Primary voice** or **Secondary voice**. For one
   project only, set `"voice"` or `"secondaryVoice"` in its [`.speak.jsonc`](#project-settings).

To install a voice by hand, download its `.onnx` and `.onnx.json` files from
[piper-voices](https://huggingface.co/rhasspy/piper-voices) into `~/.local/share/piper/voices`; it needs both. To
remove a voice, delete both files.

### The latest unreleased version

New work lands on the `dev` branch first and may be unfinished. To install from it:

- Claude Code: `/plugin install agent-aloud --marketplace apudiu/agent-aloud#dev`. It updates like the
  released version.
- OpenCode: use `#dev` in place of `#main` in step 1.

### From a clone

To change the code, or run it from your own copy, with [Bun](https://bun.sh):

```sh
git clone https://github.com/apudiu/agent-aloud.git
cd agent-aloud
bun install
bun run build
```

- Claude Code: start it with `claude --plugin-dir /path/to/agent-aloud/packages/claude-code`.
- OpenCode: add `"plugins": ["/path/to/agent-aloud/packages/opencode"]` to `~/.config/opencode/opencode.jsonc`, then
  do step 2 above.

## Usage

### Commands

| Command | What it does |
| --- | --- |
| `/speak on`, `/speak off` | Turn automatic reading on or off for this project |
| `/speak again` | Read the last reply in full |
| `/speak selection` | Claude Code only, in fullscreen mode: read the text you selected with the mouse |
| `/speak stop` | Stop reading |
| `/speak speed 1.4` | Set the speed: 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3 or 4 |
| `/speak mode first\|full\|all` | Choose what is read automatically |
| `/speak init` | Create a commented `.speak.jsonc` for this project |
| `/speak reset` | Put the settings back to their defaults; projects reading is on for stay on |
| `/speak settings` | Claude Code only: open the settings |
| `/speak` | Say whether reading is on here |

`/speak` confirms by voice and adds nothing to the chat.

### Buttons

In the desktop app:

- **Session header**: reads the last reply. It pulses while anything is being read; click it to stop.
- **Next to Copy** under each reply: reads that reply; click again to stop.
- **Next to Quote** when you select text: reads the selection; click again to stop.
- **On a question** the agent asks: next to the question, reads it again with its recommended answers;
  on each answer, reads that answer and its description. Click again to stop; neither picks an answer.
- **Command palette**: "Read last reply aloud" and "Read selection aloud". No default shortcut; set one
  under Settings > Shortcuts.

In Claude Code, a 🔊 under each reply and above a question reads it; it shows ⏹ while reading, and a click
stops it. They need Claude Code's fullscreen mode (`/tui fullscreen`), as the terminal reports no clicks
otherwise.

### Several Claude Code tabs

Only the tab you used last is read, also while you work in another program; two tabs in one project count as
two sessions. A question in another tab is announced. Closing a tab stops its reading. To hear every tab,
turn off "Only the session you're viewing".

### Settings page

**Settings > Speech** in the OpenCode desktop app, or `/speak settings` in Claude Code, which has all but the
speaker on text selection:

| Setting | Choices | Default |
| --- | --- | --- |
| Read aloud | Every message as it's written, full final reply, or first paragraph of the final reply | Every message |
| Streaming read | On: start speaking as soon as a message's second paragraph begins; off: once the message is finished. A progress update read this way starts in the primary voice and changes to the secondary one at its next paragraph. Works with "Every message" | On |
| Stop reading when | A new model message, a new message or your prompt, your prompt, or never | A new model message |
| Finish the paragraph first | On: finish the current paragraph before a new message; off: stop at once | Off |
| Primary voice | Any installed Piper voice | `en_US-amy-medium` |
| Primary voice speed | 1x to 4x presets | 1.4x |
| Secondary voice | Reads progress updates: same as primary, or any other installed voice | Same as primary |
| Secondary voice speed | Same as primary, or 1x to 4x presets | Same as primary |
| Speaker on text selection | Show the speaker next to Quote | On |
| Only the session you're viewing | On: other tabs and background sessions stay silent | On |
| Announce questions in other sessions | Say "\<session> has a question." for sessions that aren't read, and subagents | On |
| Speaker under replies | Show the speaker next to Copy | On |
| Speaker on question answers | Show speakers next to a question and on each of its answers | On |

## Configuration

### App settings

The Settings page and `/speak` save to `~/.config/agent-aloud/settings.json`, one file for every
agent tool, filled once from `~/.config/opencode/speak.json` if you had that. OpenCode's three speaker-button
switches are kept by its desktop app; Claude Code has its own two in the file.

### Project settings

`/speak init` writes `.speak.jsonc` at the project root with the settings in effect. Each key overrides
the app setting for that project only; leave a key out to use the app's value. An invalid value is
ignored for its key; a file that doesn't parse is ignored as a whole.

```jsonc
{
  "enabled": true,          // read replies aloud here
  "mode": "all",            // "first", "full" or "all"
  "interrupt": "model",     // what stops a reading: "both", "model", "user" or "never"
  "finishParagraph": false, // finish the current paragraph before switching to a new message
  "speed": 1.4,
  "voice": "en_US-amy-medium",
  // "selectionButton": true,
  // "replyButton": true,
  // "answerButton": true,
}
```

## By design, not a bug

- **OpenCode's speaker pulses while Claude Code is being read.** All apps share one voice, so the speaker in
  OpenCode's session header shows any reading, wherever it comes from. Click it to stop.
- **Stopping in one app silences the others too.** Stop ends the current reading and drops everything waiting,
  from every app.
- **A message is cut off when the next one arrives**, also by one from the other app. To hear more of it, turn on
  "Finish the paragraph first" or change "Stop reading when".
- **The voice goes on after you send a prompt.** By default only a new message stops it; change "Stop reading when".
- **A session is silent though reading is on.** Only one session per app is read: in OpenCode the one on screen in
  the desktop app or, with that app closed, the one you prompted last; in Claude Code the tab you used last. Turn
  off "Only the session you're viewing" to hear them all.
- **You hear "\<session> has a question." but not the question.** It was asked in a session you aren't viewing, or
  by a subagent.
- **Parts of a reply are skipped.** Code and tables aren't read, and a web address is read as "a link".
- **The voice changes in the middle of a message.** With a secondary voice set, a long progress update starts in
  the primary voice, until it's known to be an update. Turn off "Streaming read" to avoid it.
- **The voice pauses in the middle of a message.** It has caught up with the agent, which is still writing. Turn
  off "Streaming read" to avoid it.

## Tested with

The exact setup it's known to work on. Other versions may work too; when you confirm one, add it here
(and update its "tested with" badge at the top).

Last checked 2026-12-27 (v0.5.6):

| Component | Version |
| --- | --- |
| OS | Ubuntu 26.04.1 LTS, kernel 7.0.0-56-generic, GNOME on Wayland |
| Audio | PipeWire 1.6.2 (`pw-play`) |
| OpenCode | Desktop app and CLI 2.5.1 (Electron 44.9.1) |
| Claude Code | 2.1.358, in the terminal |
| Python | 3.14.4 |
| Piper | `piper-tts` 1.9.1, `onnxruntime` 1.32.0 |
| Voice | `en_US-amy-medium` |
| ffmpeg | 8.0.1 (only for speeds above 2x) |
| Bun | 1.5.0 (also built with 1.4.5 and 1.4.4) |
| `@opencode/plugin` | 2.5.1 |
| `solid-js` | 1.9.17 (the version the OpenCode desktop app ships) |
| `vite` / `vite-plugin-solid` | 7.3.8 / 2.11.17 |
| `jsonc-parser` | 3.3.1 |
| CPU architecture | x86_64 |

## Limits

- The speakers next to Copy and Quote find those buttons in OpenCode's own page markup (2.5.1),
  because OpenCode has no plugin hook there. An app update may move them. The Quote one looks for the
  English label.
- Speed presets were timed for the Amy voice; other voices may run slightly faster or slower.
- In Claude Code, only the first question of a set is read; it doesn't say when you move to the next.
- Not tested in Claude Code yet: background sessions, `/resume`, and prompts sent from your phone.
- Linux only for now (`pw-play`).

## Contributing

Contributions are welcome, including AI-assisted ones: see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md).

agent-aloud is built with AI coding agents; the maintainer directs, tests and answers for every change.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). The built plugins include code from other MIT-licensed projects: see the notices for
[Claude Code](packages/claude-code/LICENSE.third-party.md) and [OpenCode](packages/opencode/LICENSE.third-party.md).

agent-aloud is an independent project, not affiliated with or endorsed by Anthropic, OpenCode or Piper. Their names
belong to their owners.
