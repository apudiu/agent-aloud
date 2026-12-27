---
name: bun-homedir-ignores-home
description: Bun's os.homedir() keeps the real home even after process.env.HOME changes, so tests that need a throwaway ~/.config must mock node:os, or they read and write the user's real settings.
metadata:
  type: reference
---

Checked with Bun 1.4.5: setting `process.env.HOME` at runtime doesn't change `os.homedir()`.
`index.ts` builds `CONFIG_PATH` from `homedir()` when it loads, so `index.test.ts` mocks `node:os`
(`homedir` returns a temporary directory) and `node:child_process` (stand-in Piper and pw-play) before a
dynamic `import("./index.ts")`. Keep both mocks ahead of that import, or tests touch the real
`~/.config/opencode/speak.json` and play sound.
