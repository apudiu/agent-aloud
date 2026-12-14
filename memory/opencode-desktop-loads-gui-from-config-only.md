---
name: opencode-desktop-loads-gui-from-config-only
description: The OpenCode desktop app loads a plugin's ./gui-experimental part only for plugins listed in the global opencode.json(c); an auto-discovered plugins/ folder gets the server part only, and listing it in both loads the server part twice.
metadata:
  type: reference
---

A plugin in `~/.config/opencode/plugins/<name>/` loaded its server part, but `/api/plugin` showed
`features: { server: true }` and `/api/plugin/gui?id=<id>` returned "No active plugin with a
./gui-experimental bundle". Adding it to `"plugins"` in `~/.config/opencode/opencode.jsonc` made it
`{ server: true, gui: true }`.

With the folder both auto-discovered and listed, each location loaded the server part twice (6 loads
for 3 locations). Keep the plugin outside `plugins/` and list it once, by absolute path. The desktop
part must be a prebuilt CommonJS bundle (`dist/gui-experimental.cjs`, `bun run build`); rebuilding
reloads it in open windows. Verify with `opencode api get /api/plugin`.
