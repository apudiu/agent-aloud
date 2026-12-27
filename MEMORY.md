# Memory

Durable, non-obvious facts about this repo, its hosts and its tools, worth recalling cold on a fresh
machine. One fact per file under `memory/`. Not task state (`tasks/`), product rules (`prd/`) or
decisions (`docs/decisions/`). Rules: `AGENTS.md` → Knowledge.

Format: `memory/<slug>.md` with frontmatter `name`, `description`, `metadata.type` (`project` |
`reference`); link others with `[[slug]]`; add a one-line entry below.

## Index

- [Events carry no location](memory/opencode-events-carry-no-location.md): one plugin instance per location, every instance sees every event; filter by projectID.
- [RPC location query](memory/opencode-rpc-location-query.md): RPC without a location runs in the server's default location; pass `location[directory]`.
- [Session events for reading](memory/opencode-session-events-for-reading.md): execution.started/succeeded and text.ended drive reading; API commands add no history.
- [Update or final](memory/opencode-update-or-final.md): next tool.input.started (question or not) or step.ended finish decides; part IDs `<messageID>:text:<n>`.
- [Desktop loads GUI from config only](memory/opencode-desktop-loads-gui-from-config-only.md): list the plugin in opencode.jsonc, keep it out of plugins/.
- [Copy and Quote markup](memory/opencode-copy-quote-markup.md): injected speakers rely on app markup (2.5.1); act on pointerdown.
- [Question form](memory/opencode-question-form.md): questions are forms (form.created, kind "question", "(Recommended)" label); question box markup.
- [Service outlives the app](memory/opencode-service-outlives-app.md): quitting the desktop app leaves the server plugin running; only the `main` entry ends with it.
- [Bun homedir ignores HOME](memory/bun-homedir-ignores-home.md): tests mock node:os and child_process before importing index.ts.
- [pw-play needs --raw](memory/pw-play-needs-raw.md): without it pw-play hangs and ignores SIGTERM.
- [Piper length-scale isn't 1/speed](memory/piper-length-scale-not-inverse-speed.md): measured speed table; ffmpeg atempo above 2x.
- [Claude Code mod reading events](memory/claude-code-mod-reading-events.md): session.append per reply block, turn.complete.answer, AskUserQuestion via tool.call; `{}` commands.
- [Claude desktop session model](memory/claude-code-desktop-session-model.md): one process per tab, detach/attach on switch, where a mod draws, built-in Read aloud.
- [Mod-started daemon](memory/claude-code-mod-daemon-start.md): setsid -f from the mod outlives sessions and reloads; fetch over a Unix socket.
