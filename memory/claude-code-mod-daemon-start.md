---
name: claude-code-mod-daemon-start
description: A Claude Code mod can start a long-lived daemon that outlives the session and mod reloads with sh -c 'setsid -f … > log 2>&1 < /dev/null', and reach it with $.http.fetch over a Unix socket; helpers taking $ must be top-level functions.
metadata:
  type: reference
---

Checked in T-010 (CLI 2.1.347, desktop 2.1.345). Decision: ADR 0009.

- `$.process.spawn/open` children end at mod unload, reload and session exit. Starting the daemon
  with `$.process.run(["sh", "-c", "setsid -f <cmd> > <log> 2>&1 < /dev/null"])` returns at once and
  the daemon outlived five sessions and a hot reload. Without the redirects `run` waits for the
  pipes until its timeout.
- `$.http.fetch("http://daemon/path", { socketPath })` works with no prompt. Events can fire before
  `session.start` has started the daemon (the first `session.state`), so start it first or buffer.
- `claude plugin validate` refuses passing `$` to a helper unless the helper is a top-level function
  declaration (or a const bound to one) in the module.
