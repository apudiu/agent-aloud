---
name: piper-length-scale-not-inverse-speed
description: Piper's --length-scale doesn't map to speed as 1/speed (0.741 gave 1.25x, not 1.35x) and flattens near 2.7x; speed presets are a measured table, and above 2x ffmpeg atempo adds the rest.
metadata:
  type: reference
---

Measured 2026-12-14 with `en_US-amy-medium`, Piper 1.9.1, 3 paragraphs x 3 runs (x86_64). Audio length at 1.0 divided by length at each scale:

| length-scale | 1.0 | 0.87 | 0.775 | 0.70 | 0.64 | 0.595 | 0.475 | 0.39 | 0.20 | 0.10 |
|---|---|---|---|---|---|---|---|---|---|---|
| speed | 1.00 | ~1.10 | ~1.21 | 1.30 | 1.41 | ~1.50 | ~1.75 | ~2.00 | 2.56 | 2.68 |

Run-to-run spread is about ±0.02x (Piper's noise). Scales below ~0.39 gain little and likely garble, so
2.5x, 3x and 4x use Piper at 0.39 plus `ffmpeg -filter:a atempo=1.25|1.5|2` (pitch-preserving), which
measured exact (2.003x for 2, 3.995x for 4). The table lives in `SPEEDS` in
`packages/opencode/index.ts`; other voices may need their own measurements.
