# T-016 · Read a message while it is written

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

A long reply starts sounding while the model still writes it, in Claude Code and OpenCode (READ-042, SET-019).

## Context

Today a message is read when it is finished. Hosts can see it grow: Claude Code's `turn.step` stream has `text`
chunks (`index` = content block), OpenCode has the live-only event `session.text.delta` (`assistantMessageID`,
`ordinal`, `delta`). The voice depends on what follows a message (READ-026), unknown while it is written; the
second paragraph decides instead. READ-034 (one voice, whatever happens) must hold.

## Design

ADRs 0011 and 0012. Setting: `streaming` (default true) in `settings.json`, `effective()`, `settingsView()`,
`changeSetting()`, OpenCode's page and RPC, the pane; for the app, not per project. `VERSION` 8, version 0.5.5.

## Plan / Checklist

- [x] PRD, plan
- [x] Independent plan review; fix findings
- [x] Player, protocol, daemon, client, tests
- [x] `session.ts`, setting, tests
- [x] Claude Code mod, tests
- [x] OpenCode server and page, tests
- [x] README, CHANGELOG, ADR
- [x] Silent runs in real sessions of both apps, with a slow model stand-in
- [x] Independent code review; fix findings
- [x] `bun run check`; the user checks by ear

## Current state

On `dev` as 0.5.5 (`c8cda51`, CI passed); this file's last changes are uncommitted. No release: on hold until the
user says so.

Commits: `e08af88` 0.5.3 streaming, setting, summaries; `bf1c4bb` 0.5.4 long updates change voice (ADR 0012);
`c8cda51` 0.5.5 row IDs in long and resumed sessions.

Confirmed by the user in Claude Code (0.5.5): a long final message starts early and stays in the primary voice; the
speaker turns into a stop button under the message being read, and stops it; the speaker under an update reads in
the secondary voice.

Also confirmed by the user on 2026-12-27: lines marked "summary" are heard live (several long updates in quick
succession bring them up), and streaming works in the OpenCode app. READ-042, READ-043 and SET-019 are Verified.
The README has a new section, "By design, not a bug" (title and content by the user's request).

Left: commit this file with the README and requirements, then delete it and its dashboard row in a second commit.

After this task: OpenCode in the terminal (backlog), the release when the user says so (`docs/releasing.md`), Claude Code desktop extras (CTL-016,
CTL-017), then Codex.

## Findings

- **Silence that isn't a bug**: with "Only the session you're viewing" on, the voice follows the tab used last.
  Ask which tab the user was in before looking for a fault.
- **Summaries**: Claude Code asks the model for `thinking.display: "updates"`, so some updates arrive as a
  `thinking` block with text and are drawn as an `AssistantMessage` with `isSummary`. The block's signature decides;
  other thinking isn't drawn. Only the drawing tells them apart, so the mod reports a summary when it is drawn.
- **Row IDs**: `session.append` gives a row's full uuid. In a long or resumed session `ui.render` gives the same
  first four groups and `000000000000` (the block's number) as the last. `rowOf()` in `register.tsx` compares the
  first 24 characters. Short sessions have equal IDs, so test with a resumed long one.
- **Retries**: a broken response is repeated inside one `turn.step`; `engine` chunks come between the attempts and
  none inside a block, pings included.
- **Order in a step**: text row, then the `tool` chunk, then the tool's row. A drawing comes a few ms after its row.
- **Early start** only for the mode `all`, from the second readable paragraph; code and tables don't count.
- A message typed in mid-turn fires `prompt.submit` at once, so it counts as using the tab.

## Known limits

- A repeated response that comes out differently is read from its start (silent after Stop).
- If the daemon crashes in mid-message, the rest of that message is lost.
- An update's first paragraph is primary, and later ones too if the model writes slowly (ADR 0012).
- A reading that has caught up waits at most five minutes for more text.
- Updating a running OpenCode from 0.5.2 or older may cut the current reading off once.

## Decisions (task-local)

- User, 2026-12-27: start when the second paragraph begins; only in the mode `all`; in both apps; a setting to turn
  it off, on by default, named "Streaming read", its description telling the effect on the voices (SET-019).
- User, 2026-12-27: a long update starts in the primary voice and changes to the secondary one at the next paragraph
  (ADR 0012).

## Blockers / open questions

- none

## Verification

- At `c8cda51`: 184 repo tests, 15 mod tests, types, lint, builds, CI.
- Silent runs in real Claude Code and sandboxed OpenCode with a slow stand-in model: early start, each paragraph
  once, code skipped, voices, broken connection and retry, Esc, `/speak stop`, killed daemon, fullscreen,
  `/reload-plugins`, resumed long session.

## Key files

- `packages/core/src/{player,session,daemon,client,protocol,settings,commands}.ts`
- `packages/claude-code/hooks/{register.tsx,link.ts,settings.ts}`, `packages/opencode/index.ts`, `src/gui.tsx`
