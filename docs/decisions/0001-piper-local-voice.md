# ADR 0001: Piper for the voice, pw-play for playback

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: the speech engine and audio output on Linux

## Context

Options weighed: `spd-say` (speech-dispatcher, already installed, robotic), local neural voices (Piper,
Kokoro; 50–300 MB per voice) and cloud TTS (OpenAI, ElevenLabs: best quality, paid per character, and
every reply leaves the machine). The user chose Piper.

The original `rhasspy/piper` is archived; the maintained project is `OHF-Voice/piper1-gpl`, published as
`piper-tts` on PyPI (Python only, no standalone binary). Ubuntu's Python lacked `venv` until
`python3-venv` was installed.

## Decision

- `piper-tts` 1.9.1 in a venv at `~/.local/share/piper/venv`; voices in `~/.local/share/piper/voices`
  (default `en_US-amy-medium`, chosen by the user).
- Piper writes raw PCM (`--output-raw`, text on stdin) into `pw-play --raw` at the voice's sample rate.
- `ffmpeg` sits between them only for speeds above 2x ([ADR 0004](0004-speed-presets.md)).

## Consequences

- Fully local and free; about 300 MB of memory while synthesizing; an 11 s paragraph synthesizes in
  0.6–0.8 s on an x86_64 desktop CPU.
- Linux with PipeWire only, for now; other platforms need another player.
- Each Piper run loads the voice (~0.4 s), which shows as a pause between paragraphs
  ([ADR 0003](0003-paragraph-playback-queue.md)).
