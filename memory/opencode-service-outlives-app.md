---
name: opencode-service-outlives-app
description: Quitting OpenCode's desktop app leaves `opencode-cli serve --service` running with the server plugin in it; only the plugin's `main` entry (Electron main process) ends with the app.
metadata:
  type: reference
---

Seen in T-011 on the desktop app 2.5.1. The server part, its timers and its connections go on after the app
quits, so nothing there can tell that the user closed it. `Plugin.define({ main })` in `src/gui.tsx` runs in
the app's main process, from the same bundle as the windows: get Node modules inside it with `process.getBuiltinModule`, never at the top.
Windows also report on `beforeunload`, but nothing says that such a call arrives. See
[[opencode-desktop-loads-gui-from-config-only]].
