# Changelog

All notable changes to agent-aloud. The format follows
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Release steps: `docs/releasing.md`.

## [Unreleased]

### Added

- OpenCode plugin (`packages/opencode`): reads replies aloud with a local Piper voice.
- Automatic reading per project, in three modes: first paragraph, full final reply, every message as
  it's written.
- Speaker buttons in the session header, next to Copy under each reply, and next to Quote on a text
  selection; palette commands to read the last reply or the selection.
- Speed presets from 1x to 4x.
- Choice of what stops a reading (a new message, your prompt, both or never), and whether a new message
  waits for the current paragraph.
- Only the session on screen reads automatically.
- Per-project overrides in a commented `.speak.jsonc`, created with `/speak init`.
- `/speak reset` puts the settings back to their defaults.
- Settings > Speech page in the OpenCode desktop app. Out of the box it reads every message as it's
  written, at 1.4x, and a new model message cuts in at once.
- Questions the agent asks are read aloud with their recommended answers, each one as you reach it, and
  the question and each answer have a speaker button. Questions in sessions you aren't viewing, and from subagents, are announced as
  "<session> has a question."
- An optional secondary voice reads the agent's progress updates, so they sound different from the
  final reply, at its own speed if you like. Both voices can be picked on Settings > Speech, which also
  shows where to get more voices.
- Claude Code in the terminal (`packages/claude-code`): reads replies and questions as in OpenCode, with
  `/speak`, a settings pane (`/speak settings`) and, in fullscreen mode, a speaker under each reply and above
  questions. With several tabs open, only the one you used last is read; closing a tab stops its reading.
  Install it with `/plugin install agent-aloud --marketplace apudiu/agent-aloud`.
- One-line install for OpenCode with `opencode plugin add`: no clone, no build, and Bun is no longer needed there.
- One voice at a time across every agent tool, session and project: a small background program plays all
  readings, starts by itself and leaves after 10 idle minutes.

### Changed

- App settings moved to `~/.config/agent-aloud/settings.json`, shared by every agent tool; your OpenCode
  settings are copied there once. After updating, run `bun install` and `bun run build`, then quit
  OpenCode, stop its background service and open it again (README, Install).
- Quitting the OpenCode desktop app ends its reading within a second.
- Stop also drops messages waiting in other agent tools.

### Fixed

- A settings file that can't be parsed is no longer replaced with the defaults.
- The speaker no longer keeps pulsing after Stop in the pause between two messages.
