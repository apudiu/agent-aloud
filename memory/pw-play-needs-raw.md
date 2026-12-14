---
name: pw-play-needs-raw
description: pw-play reads raw PCM from stdin only with --raw; without it, it fails to open "-" or hangs, and hung ones ignore SIGTERM, so stale pw-play processes pile up.
metadata:
  type: reference
---

Piper's `--output-raw` is headerless 16-bit mono PCM. `pw-play --rate 22050 --channels 1 --format s16 -`
without `--raw` treats `-` as a sound file: run by hand it fails ("Format not recognised"), but spawned
from the plugin three processes hung for 19 minutes and ignored SIGTERM (needed `kill -9`).

Always `pw-play --raw --rate <voice rate> --channels 1 --format s16 -`. A healthy `--raw` pw-play exits
about 60 ms after SIGTERM. The rate comes from the voice's `<voice>.onnx.json` (`audio.sample_rate`),
not a constant. Check for leftovers with `pgrep -a pw-play`.
