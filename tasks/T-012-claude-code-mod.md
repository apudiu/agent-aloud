# T-012 · Claude Code mod, terminal first

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

Claude Code in the terminal reads replies aloud as OpenCode does: automatic reading in the three modes,
updates in the secondary voice, questions, `/speak`, a settings pane, a speaker under replies and above
questions. Desktop extras (right-click menu, hover-only speaker) are a later task.

## Context

ADR 0009 (a mod), ADR 0010 (the daemon). Requirements: HOST-002, HOST-007, READ-001..036 where they apply,
READ-033, READ-037, READ-038, CTL-015, CTL-016, CTL-018, CTL-019, SET-015..017. Memory:
`claude-code-mod-reading-events`, `claude-code-mod-daemon-start`, `claude-code-desktop-session-model`.

Checked against the mod API of Claude Code 2.1.358:
- A mod's module has no Node and no `import()`; it imports only files of its own folder. An installed
  plugin is a copy of that folder, so `packages/core` isn't there.
- `$.process.hookEnv()` gives `CLAUDE_PID`, `CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_ROOT`,
  `CLAUDE_CODE_SESSION_ID`.
- `$.http.stream` gives a response in pieces, at most 10 minutes per call; `$.http.fetch` takes `socketPath`.
- Engine state has `focus`: `focused`, `blurred` or `unknown`.
- `/clear` and `/resume` change the session ID in the same process without `session.start` or a focus event;
  `session.end` gives `other` for a closed terminal, `/tui` and `claude -p` alike.
- `session.append` with `door: "response"` gives reply blocks; `prompt.submit` has `origin` and `turnId`.
- Commands registered with `immediate: true` run during a turn; answering `{}` prints nothing.

## Design

**The mod reports, the daemon decides.** The mod can't read settings, voices or `.speak.jsonc`, so that
logic runs in the daemon (`packages/core/src/session.ts`); a Codex port can use the same.

- `POST /session` `{ client, session: { project, root, title?, attended }, event }`, one at a time, in order:
  `focus`, `prompt`, `text` `{ id, text }`, `tool` `{ name }`, `turn-end` `{ reason, answer }`, `question`,
  `question-closed`, `read` (a speaker; the daemon remembers by `id` whether it was an update, READ-028),
  `read-question`, `speak` `{ args, lastReply }`.
- `GET /settings`, `POST /settings`: values, choices and installed voices for the pane (CTL-019).
- `/speak` actions and the effective settings move to core and OpenCode uses them too, so wording and rules
  can't drift apart.
- Held messages count as busy when draining, and go on the user's Stop (READ-036). `VERSION` goes to 4.
- Stop goes through the existing `/stop`, ahead of what is queued.

**Session closes: its reading stops at once** (READ-038). The mod's event stream carries `CLAUDE_PID`. When
the stream is lost and that process is gone, its readings stop; while it runs, the mod is reloading or
renewing and has 5 s to come back; the process is looked at every 50 ms. `session.end` is not used: its
reason can't tell a closed terminal from `/tui`. The mod opens the next stream before the 10-minute limit.

**Several tabs.** The user works in several terminal tabs, in different projects and sometimes the same one (2026-12-27); this
must work (READ-037, which replaces READ-032):
- The current session is the one whose tab last had focus or got a prompt from the user. It stays current while the user is in another program or a tab without Claude Code.
- One current session for all Claude Code sessions of the user, kept in the daemon by process, as `/clear` changes
  the session ID, and never by project: two tabs in one project are two sessions.
- Only it is read automatically; another one's question is announced by its title (READ-017). When it
  closes, none is current until a tab gets focus or a prompt.
- The mod sends its last focus or prompt time again on every connect, and the newest wins, so a restarted
  daemon knows the current tab.
- A background session (`CLAUDE_CODE_SESSION_ATTENDED=0`) becomes current only by focus, not by a prompt.
- A reading that plays goes on when the user switches tabs, as in OpenCode (ADR 0007).
- With "only the session you're viewing" off, every session is read, by the "Stop reading when" setting.

**The mod** (`packages/claude-code`): `.claude-plugin/plugin.json`, `hooks/hooks.json`,
`hooks/register.tsx`, `types/index.d.ts`. Every hook passes on with `next(e)` first or without waiting for
the daemon: a slow or missing daemon must never hold up Claude Code. Failures are silent in the chat and go
to the debug log.
- Does nothing unless `session.start` says `surface: "terminal"` (`claude -p` has none).
- Starts the daemon with the `sh -c 'setsid -f …'` form, redirects included, or `$.process.run` waits; with
  `bun` from `PATH`, else `~/.bun/bin/bun`. Checks the socket directory's owner and mode with `stat`.
- Knows the daemon by `/hello`, not by the stream's first line: another mod that hooks `http.fetch` makes the
  stream arrive in one piece at its end. Requests time out after 2 s; one that timed out isn't sent again.
- `tool` comes from the `turn.step` stream, 1 ms after the text; the `tool_use` row only comes once the tool's
  whole input is written, long after the 3 s limit (READ-030).
- Leaves out everything with `agentId` except questions (READ-018), rows by `<synthetic>` (API errors), and
  questions other mods ask. The user's prompts are those of origin `composer`, not `isMeta`.
- Project: `$.vcs.detect`, `mainRoot` for the opt-in and `root` for `.speak.jsonc`, as OpenCode does; the
  launch folder outside git.
- Speaker under a reply block (CTL-016) and above a question (CTL-018), one state value per reply; `/speak
  settings` opens the pane (CTL-019). Drawing reads `$.state` only.

**Build**: `bun build` bundles the daemon with core into `packages/claude-code/dist/daemon.ts.js`, so the
folder works on its own. The name must keep `daemon.ts`: a daemon ends players whose parent isn't one. `dist` is not committed, as with OpenCode. Installed by path for now
(README); a marketplace entry comes with the first release.

**Versions**: OpenCode's and Claude Code's copies of the daemon carry the same `VERSION` from one checkout.

## Plan / Checklist

- [ ] Live checks in the terminal with a throwaway mod, no sound:
  - [x] focus: `unknown` at start, then every change reaches the mod as `state.set` of `engine.focus`;
        Claude Code asks the terminal for focus reports. The user's terminal reports it for tabs and for other windows (user, 2026-12-27)
  - [x] agent view (by the review): opening a background session raises `focused`, leaving it `blurred`
  - [x] closed window: `session.end` (`other`) 0.17 s after, process gone after 0.74 s; killed outright: no
        `session.end`, process gone after 0.04 s. `CLAUDE_PID` is the session's own process
- [x] Independent plan review: 19 confirmed findings, taken into the design
- [x] PRD: READ-037 (last used tab, replaces READ-032), READ-038 (session closes)
- [x] `session.ts`, `commands.ts` and the daemon routes, with tests
- [x] Settings pane (CTL-019), speaker switches (SET-018), READ-039..041, HOST-008
- [x] The mod: reading, questions, `/speak`, speakers, several tabs, closing; validated and tested
- [x] Silent runs in real sessions: voices with slow tool input, a question, `/clear`, `/speak`, on and off,
      two tabs in one project, a tab closed (silent after 0.13 s), a session killed (0.02 s)
- [x] Docs: README, CHANGELOG, AGENTS, memory
- [x] Independent code review: 9 defects, all fixed with tests (not `turn.step` going on without a tool)
- [x] `bun run check`; the user checked by ear and on screen (2026-12-27): voices, speakers, questions in both
      tabs, the pane, closing a tab

## Current state

Built, reviewed, fixed and documented; works in real isolated sessions with a silent stand-in voice and for
the user in Warp. Next: commit when the user asks. Not tested: background sessions and `/resume` with this mod, real
Remote Control prompts, the missing-Bun message on screen (tested in the kit), the real 9-minute stream renewal
(the review ran it shortened).

## Decisions (task-local)

- User, 2026-12-27: closing a Claude Code session stops its reading at once, as in OpenCode.
- User, 2026-12-27: own speaker switches for Claude Code (SET-018); `/clear` and `/resume` stop the reading
  (READ-039); leaving a background session doesn't; Remote Control prompts count (READ-040); untitled
  sessions by folder (READ-041); a message when Bun is missing (HOST-008).
- User, 2026-12-27: no speakers outside fullscreen mode.
- User, 2026-12-27 (T-010): terminal first. One "Stop reading when" setting for everything (T-011).

## Blockers / open questions

- none

## Verification

- Real sessions without a model: `ANTHROPIC_BASE_URL` at a local stand-in and a separate `CLAUDE_CONFIG_DIR`
  (`claude plugin test` has no network or processes).
- `bun run check`; `claude plugin validate` and `claude plugin test` on the package.
- User, in the terminal: the three modes, both voices, a question, `/speak` actions, the pane, speakers,
  closing the terminal mid-reading, and OpenCode and Claude Code taking turns with one voice.

## Key files

- `packages/core/src/daemon.ts`, `client.ts`, `player.ts`, `settings.ts`, `text.ts`
- `packages/opencode/index.ts`: the behavior to match
