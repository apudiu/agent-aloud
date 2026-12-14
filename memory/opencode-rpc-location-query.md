---
name: opencode-rpc-location-query
description: A plugin RPC call without a location runs in the server's default location (the home folder here), not the caller's project; pass location[directory] over HTTP or { location } from the client.
metadata:
  type: reference
---

`POST /api/rpc/<id>/<method>` takes the location as a deep-object query parameter,
`?location[directory]=/abs/path` (URL-encoded `location%5Bdirectory%5D=`). Without it, OpenCode routes
the call to its default location, so per-project state (such as `.speak.jsonc`) reads from the wrong
folder: a test run from a project directory returned the home folder's empty settings.

From the desktop part, pass it as the second argument:
`ctx.client.rpc(Speak).project({}, { location: { directory: session.directory } })`.
The body is always `{"input": {...}}`. `opencode api` does not add the location from your cwd.
