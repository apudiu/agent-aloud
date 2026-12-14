# agent-aloud

Hear your coding agent's replies read aloud, with a local voice ([Piper](https://github.com/OHF-Voice/piper1-gpl)).
Nothing leaves your machine.

Supported today: [OpenCode](https://opencode.ai) V2 (desktop app and terminal UI). Claude Code and Codex are
planned.

## What it does

- Reads replies automatically in the projects you turn it on for: the first paragraph of the final reply, the whole
  final reply, or every message as it's written.
- Speaker buttons: in the session header, next to Copy under each reply, and next to Quote when you select text.
  Click again to stop.
- Speeds from 1x to 4x, timed so each preset plays at that speed.
- Only the session you're viewing speaks; background sessions stay quiet.
- Choose what stops a reading (a new message, your prompt, both or never), and whether a new message waits for the
  current paragraph to finish.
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

- Linux with PipeWire (`pw-play`)
- Python 3 with `venv`, for Piper
- `ffmpeg`, only for speeds above 2x
- OpenCode 2.5.1 or later, and [Bun](https://bun.sh) to build the plugin

## Tested with

The exact setup it's known to work on. Other versions may work too; when you confirm one, add it here.

Last checked 2026-12-14 (v0.5.0):

| Component | Version |
| --- | --- |
| OS | Ubuntu 26.04.1 LTS, kernel 7.0.0-48-generic, GNOME on Wayland |
| Audio | PipeWire 1.6.2 (`pw-play`) |
| OpenCode | Desktop app and CLI 2.5.1 (Electron 44.9.1) |
| Python | 3.14.4 |
| Piper | `piper-tts` 1.9.1, `onnxruntime` 1.32.0 |
| Voice | `en_US-amy-medium` |
| ffmpeg | 8.0.1 (only for speeds above 2x) |
| Bun | 1.4.5 (also built with 1.4.4) |
| `@opencode/plugin` | 2.5.1 |
| `solid-js` | 1.9.17 (the version the OpenCode desktop app ships) |
| `vite` / `vite-plugin-solid` | 7.3.8 / 2.11.17 |
| `jsonc-parser` | 3.3.1 |
| CPU architecture | x86_64 |

## Install

1. Install Piper and a voice:

   ```sh
   python3 -m venv ~/.local/share/piper/venv
   ~/.local/share/piper/venv/bin/pip install piper-tts==1.9.1
   ~/.local/share/piper/venv/bin/python -m piper.download_voices --data-dir ~/.local/share/piper/voices en_US-amy-medium
   ```

2. Build the plugin:

   ```sh
   git clone https://github.com/apudiu/agent-aloud.git
   cd agent-aloud
   bun install
   bun run build
   ```

3. Add it to `~/.config/opencode/opencode.jsonc`, using the absolute path:

   ```jsonc
   {
     "plugins": ["/path/to/agent-aloud/packages/opencode"]
   }
   ```

4. In a session, run `/speak on` to turn reading on for that project.

## Use

| Command | What it does |
| --- | --- |
| `/speak on`, `/speak off` | Turn automatic reading on or off for this project |
| `/speak again` | Read the last reply in full |
| `/speak stop` | Stop reading |
| `/speak speed 1.4` | Set the speed (1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3, 4) |
| `/speak mode first\|full\|all` | What is read automatically |
| `/speak init` | Create a commented `.speak.jsonc` for this project |
| `/speak` | Say whether reading is on here |

Everything else is on **Settings > Speech** in the desktop app. App settings live in
`~/.config/opencode/speak.json`.

## Project settings

`/speak init` writes `.speak.jsonc` at the project root with the settings in effect. Each key overrides the app
setting for that project only; leave a key out to use the app's value:

```jsonc
{
  "enabled": true,          // read replies aloud here
  "mode": "all",            // "first", "full" or "all"
  "interrupt": "both",      // what stops a reading: "both", "model", "user" or "never"
  "finishParagraph": true,  // finish the current paragraph before switching to a new message
  "speed": 1.4,
  "voice": "en_US-amy-medium",
  // "selectionButton": true,
  // "replyButton": true,
}
```

## Limits

- The speakers next to Copy and Quote find those buttons in OpenCode's own page markup (2.5.1), because OpenCode has
  no plugin hook there. An app update may move them. The Quote one looks for the English label.
- Speed presets were timed for the Amy voice; other voices may run slightly faster or slower.
- Linux only for now (`pw-play`).

## License

MIT
