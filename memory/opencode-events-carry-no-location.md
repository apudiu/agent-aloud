---
name: opencode-events-carry-no-location
description: OpenCode starts one plugin instance per open location, and every instance receives every session's events with no location on them; filter by the session's projectID or each reply is handled by whichever instance sees it first.
metadata:
  type: reference
---

OpenCode 2.5.1 loads a server plugin once per location (for example the home folder and two
projects at once), in one process. `ctx.event.subscribe` gives each instance the events of **all**
sessions, and `session.execution.*` / `session.text.ended` events have no `location` field.

The first version claimed each event in whichever instance saw it first and checked opt-in against that
instance's own project, so replies in an opted-in project were randomly skipped.

Fix in `packages/opencode/index.ts` (`ownsSession`): fetch the session (`ctx.session.get`, fields under
`data`) and handle it only if `session.projectID === ctx.location.project.id`, falling back to
`session.location.directory`. Shared state across instances (player, queue, seen events) lives on
`globalThis.__speakPlugin` so one reply is spoken once. See [[opencode-rpc-location-query]].
