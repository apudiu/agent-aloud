# Changelog

All notable changes to agent-aloud. The format follows
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Release steps: `docs/releasing.md`.

## [Unreleased]

## [0.5.7] - 2026-12-31

Documentation only; reading works as in 0.5.6.

### Added

- README: the install steps download two voices, and "More voices" shows how to find, install and remove others.
- License notices for the third-party code in the built plugins.

## [0.5.6] - 2026-12-27

First release: hear replies from OpenCode (desktop app and terminal) and Claude Code (terminal) read aloud
with a local Piper voice. Linux only.

### Added

- One-line install from GitHub for both apps, with nothing to build (README, Install).
- Automatic reading, turned on per project with `/speak on`, in three modes: first paragraph, full final
  reply, or every message as it's written.
- Long replies start sounding while they are still being written, from their second paragraph on ("Streaming
  read", on by default).
- One voice at a time across every app, session and project: a small background program plays all readings,
  starts by itself and leaves after 10 idle minutes.
- Updates that Claude Code marks "summary" are read like any other.
- Questions the agent asks are read aloud with their recommended answers. Questions in sessions you aren't
  viewing, and from subagents, are announced as "\<session> has a question."
- An optional secondary voice, with its own speed, for the agent's progress updates.
- Speed presets from 1x to 4x.
- Choice of what stops a reading (a new message, your prompt, both or never), and whether a new message
  waits for the current paragraph.
- Shared settings in `~/.config/agent-aloud/settings.json`; `/speak reset` puts them back to their defaults.
- Per-project overrides in a commented `.speak.jsonc`, created with `/speak init`.
- OpenCode: speaker buttons in the session header, under each reply, on a text selection and on questions;
  palette commands to read the last reply or the selection; a Settings > Speech page. Only the session on
  screen reads automatically.
- Claude Code: `/speak`, a settings pane (`/speak settings`) and, in fullscreen mode, a speaker under each
  reply and above questions, and `/speak selection` to read the text you selected. With several tabs open, only the one you used last is read; closing a tab stops
  its reading.

[Unreleased]: https://github.com/apudiu/agent-aloud/compare/v0.5.7...HEAD
[0.5.7]: https://github.com/apudiu/agent-aloud/compare/v0.5.6...v0.5.7
[0.5.6]: https://github.com/apudiu/agent-aloud/releases/tag/v0.5.6
