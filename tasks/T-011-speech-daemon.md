# T-011 · Shared speech daemon, with OpenCode moved onto it

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

One local daemon (`packages/core`) owns Piper, the player, the queue and the stop rules for every
session and host. The OpenCode plugin uses it and behaves as before; app settings live in
`~/.config/agent-aloud/settings.json`. The Claude Code mod is the next task, not this one.

## Context

ADR 0009 (mod + shared daemon), ADR 0003 (queue and cut-in), ADR 0006 (settings layers), SET-015,
SET-016, READ-006, READ-016, READ-019, READ-021, READ-022. Memory: `claude-code-mod-daemon-start`,
`bun-homedir-ignores-home`, `pw-play-needs-raw`.

Checked 2026-12-27:
- OpenCode 2.5.1's binary runs a script as Bun 1.4.4 with `BUN_BE_BUN=1`, so the plugin can start the
  daemon with `process.execPath`; Bun need not be on the desktop app's PATH. Claude Code's binary did
  not (it hung), so the mod will need `bun` itself.
- Mods reach a Unix socket with `$.http.fetch(url, { socketPath })`: absolute path, near 100 bytes at
  most, no NUL (so no abstract socket). Hence HTTP over a path socket.
- `bun run check` fails at HEAD: two `lib.test.ts` lint tests use a fixed `Updated` date that is now
  older than the 7-day limit.

## Design

`packages/core` (`agent-aloud-core`, private, workspace dependency of the hosts):

- `settings.ts`: `Config`, defaults, presets, read/write, one-time carry-over (SET-016), project file,
  voices, `/speak init` template. Moved from `index.ts`, no rule changes.
- `text.ts`: Markdown clean-up, question reading, announcement, `kindOf`. Moved.
- `player.ts`: `createPlayer()`: `say`, `enqueue`, `cutIn`, `stop`, `closeQuestion`, state listener.
  Moved from the shared state in `index.ts`; no host names in it.
- `daemon.ts`: `Bun.serve({ unix })` around one player.
  - `GET /hello` → `{ protocol, version }`; `POST /play` `{ client, how, finish?, reading }`;
    `POST /stop` `{ client, dropHeld }`; `POST /close-question` `{ id }`; `POST /quit`.
  - `GET /events?client=<id>`: newline-delimited JSON: state changes and `stopped`. The state is the first
    line (headers aren't sent before data), then a heartbeat every 20 s; `idleTimeout: 0`, or Bun cuts a
    quiet stream after about 10 s.
  - Bodies are validated, voice name and speed included; a bad one gets 400 and changes nothing.
- `client.ts`: starts the daemon when it doesn't answer, sends requests, keeps the event stream open.

Settings file, now written by several processes: write a temporary file and rename it; a setter re-reads
and changes its own key only; a file that exists but can't be parsed is never written over (today one bad
read during a setter would save defaults and lose every opt-in). Carry-over creates the file exclusively,
and creates nothing when `speak.json` doesn't parse.

Socket: `/run/user/<uid>/agent-aloud/speech.sock`, else `/tmp/agent-aloud-<uid>/`; by user ID, not
`XDG_RUNTIME_DIR`, so differing environments still meet at one daemon; directory 0700, refused if owned by someone else.

Start: `setsid -f flock -n -o <dir>/lock <bun> --no-env-file --config=/dev/null daemon.ts` from the socket
directory (otherwise Bun runs a project's `bunfig.toml` preload and loads its `.env`). `flock` holds the
lock for the daemon's lifetime, so of two starters one wins and may safely remove a stale socket. The
client starts it at setup and retries `/hello` for up to 3 s. Failures of client and daemon go to a
size-capped log there (`console.error` doesn't reach OpenCode's log).

Client: one per host process, on `globalThis` in OpenCode with a fixed ID, so a plugin reload or a closed
project doesn't end it. Calls return at once and join one ordered queue, with a timeout per request.
`stop` empties unsent plays and never starts a daemon; `close-question` removes that question's unsent
plays. On stream loss it reports `speaking: false`, then takes the daemon's state on reconnect.

Upgrade: `version` is an ordered number in the code. Only a newer client replaces an older daemon: `/quit`
makes it refuse new plays and exit once nothing plays, waits or pauses; the client keeps its plays queued
until its own daemon has the lock. An older client uses a newer daemon while `protocol` matches.

Exit: after 10 minutes with nothing playing and no event stream open.

Host closes: its readings, playing and waiting, are dropped (READ-035). "Gone" means it had a stream and
lost it for 5 s.

One voice, whatever happens (READ-034): `pw-play` runs as `flock --no-fork <lock> pw-play …`, so the audio
program itself holds the lock while it sounds. A second daemon, or a new one after a crash, waits until
the old sound has ended; the kernel frees the lock even on SIGKILL. The lock is in
`~/.local/state/agent-aloud/`, the same for every environment. A player that ignores a stop is killed
hard after 1 s.

Update or final (READ-026..030): holding stays in the host, whose events decide it. `stopped` is raised
only for a user's Stop (`dropHeld`), never for a prompt or for `say` replacing a reading; the sender drops
its own held messages at once and ignores the echo. `stops` (asked-for lookups yield to a later stop) is
counted in the host on local `say` and `stop` and on a remote `stopped`.

OpenCode plugin: seen events, windows, forms and steps stay on `globalThis`; player calls go through the
client. RPC contract and desktop part unchanged. The `status` RPC answers from the last state received. An old
in-process player found on first load is silenced for good.

## Plan / Checklist

- [x] Independent plan review (13 findings, all taken into the design above)
- [x] Fix the two date-dependent lint tests, so `bun run check` can pass
- [x] Bump the repo's Bun pins to 1.5.0
- [x] `settings.ts`, `text.ts` in core; carry-over and unreadable-file tests (SET-016)
- [x] `player.ts` with its tests; fixes a bug still in the plugin: Stop in the 500 ms pause left the state speaking
- [x] PRD: READ-034..036, CTL-020, SET-017
- [x] `daemon.ts`, `client.ts`; tests over real sockets with silent stand-ins, on Bun 1.5.0 and 1.4.4
- [x] OpenCode on the client; its playback tests run against an in-process player
- [x] Docs: README, CONTRIBUTING, AGENTS, CHANGELOG, ADR 0010
- [x] Independent code review: 12 confirmed findings, all fixed with tests
- [x] `bun run check`; user checked OpenCode by ear

## Current state

Built, reviewed and tested without sound. The user's check in the real OpenCode, 2026-12-27: voices,
question, header stop and waiting ("Never") all good; quitting did not stop the reading, as the background
service outlives the app. Fixed with a `main` entry that holds a connection while the app runs
(`presence.ts`); proven with the built bundle in Node killed mid-reading. The user repeated the quit check: all
good, about 5 s. Then, on request, made to stop within a second. Next: commit and close; the user hears the
faster stop after the next service restart. Nothing of T-011 is committed.

Left as is: two processes saving a setting in the same instant can lose one of the two changes.

## Decisions (task-local)

- Build order and settings path: user, 2026-12-15 (T-010). T-010's ten requirements approved and the
  mod scoped terminal first: user, 2026-12-27.
- Lint test dates fixed here, not in their own task: this task's verification needs the check to pass.
- Bun pins go from 1.4.5 to 1.5.0 in this task: user, 2026-12-27. The daemon must also run on Bun 1.4.4,
  which OpenCode 2.5.1 bundles.

- Every test file that reaches core settings swaps the home directory first: reading settings can create
  the file (SET-016). One run without that made a real `~/.config/agent-aloud/settings.json`; removed.

- User, 2026-12-27: OpenCode closing stops its reading (READ-035); its header speaker shows and stops any
  tool's reading (CTL-020); Stop is everywhere (READ-036); wording for an unreadable file (SET-017);
  never two voices (READ-034). Claude Code sessions closing: to ask in the Claude Code task.

- User, 2026-12-27: wants a choice between "a new reading replaces the current one" and "it waits".
  The `interrupt` setting (READ-021) is that choice, and through the daemon it holds across tools.
  One setting for everything, no separate one for other sessions or tools (user, 2026-12-27).

- User, 2026-12-27: the Settings page says the same sentence when it can't save (SET-017). Commit and
  close this task, without pushing, once the listening check is good.

## Blockers / open questions

To check in the real app: whether a one-shot OpenCode command still ends by itself with the event stream
open, and whether OpenCode's server runs in a systemd scope that would end the daemon too.

## Verification

- `bun run check` passes.
- Silent end-to-end: daemon with stand-in `piper` and `pw-play`; two clients; one voice at a time; stale
  socket, two simultaneous starts, version mismatch, client gone, idle exit.
- User: OpenCode reads, stops, cuts in and pulses its speakers as before, after a plugin reload too;
  `settings.json` holds the old settings and `speak.json` is unchanged.

## Key files

- `packages/opencode/index.ts`: source of the moved code
- `packages/opencode/index.test.ts`: behavior to keep
- `docs/decisions/0009-claude-code-mod-and-speech-daemon.md`: the decision this builds
