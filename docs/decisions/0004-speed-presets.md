# ADR 0004: Speed as measured presets, ffmpeg atempo above 2x

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: `SPEEDS` in `packages/opencode/index.ts`

## Context

Piper controls speed through `--length-scale`, which isn't 1/speed: 0.741 gave 1.25x instead of 1.35x,
and speed flattens near 2.7x however low the scale goes (measurements in
[`memory/piper-length-scale-not-inverse-speed.md`](../../memory/piper-length-scale-not-inverse-speed.md)). The user wanted presets that really play at their speed, up
to 4x.

## Decision

- Presets 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3, 4 (chosen by the user), each mapped to a timed
  length-scale.
- 2.5x, 3x and 4x run Piper at its 2x scale (0.39) and add `ffmpeg atempo` 1.25, 1.5 or 2, which keeps
  the pitch and measured exact.
- Only presets are accepted, in settings and `.speak.jsonc`; anything else falls back.

## Consequences

- Presets are accurate to about ±0.02x for Amy; other voices may differ and would need their own table.
- `ffmpeg` is needed only above 2x. How 2x and above sound was not checked by ear.
