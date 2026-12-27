# T-010 · Claude Code port: feasibility pass and hands-on checks

Status: in progress
Owner: @apudiu
Started: 2026-12-15 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

Know, feature by feature, what agent-aloud can do in Claude Code (desktop app Code tab first, CLI
second), backed by docs or a hands-on check for every answer. Planning only: no product code in this
task; the build gets its own tasks.

## Context

HOST-002 (Claude Code) is the next port (`prd/hosts.md`). ADR 0002 already noted that hosts without a
long-lived plugin process need a separate speech service. The user asked for a no-guessing pass.

Sources (checked 2026-12-15):
- **[docs]** code.claude.com/docs: `hooks`, `statusline`, `desktop`, `desktop-linux`, `sessions`,
  `plugins/mods/{overview,events,reference,api,interface,admin,troubleshoot}`, `plugins/{install,
  components,manifest-reference,marketplace-reference}`, `skills`, `mcp`, `channels`, `voice-dictation`.
- **[types]** the API declaration Claude Code 2.1.347 generates for mods (`claude-code.d.ts`, the
  bundled `plugin-authoring` skill); authoritative for that build.
- **[local]** this machine: CLI 2.1.341–2.1.347, transcripts under `~/.claude/projects/`.

## Feature inventory (active PRD requirements)

- Reading: opt-in per project (READ-001); modes first/full/all, default all (READ-020); text cleanup
  (READ-003); top-level only, skip failed/interrupted (READ-004); only the viewed session (READ-005);
  one voice at a time (READ-006); stop rules (READ-021); prompt stops at once (READ-008); every model
  message counts (READ-009); finish paragraph + 500 ms (READ-022); speeds, default 1.4 (READ-011,
  -023); Piper voice + fallbacks (READ-012, -027); local only (READ-013); asked-for readings cut in
  (READ-014); questions + recommended answers, later ones as the user moves (READ-025); answered
  question stops (READ-016); "X has a question" for other sessions (READ-017) and subagents
  (READ-018); reloads keep reading (READ-019); secondary voice/speed for updates (READ-026, -028..-031).
- Controls: `/speak …` (CTL-012); spoken confirmation, nothing in chat (CTL-002); replay (CTL-003);
  header speaker (CTL-004); palette commands (CTL-005); read selection (CTL-006, -010); speakers next
  to Quote (CTL-007) and Copy (CTL-008); `/speak init` (CTL-009); reset (CTL-013); question + answer
  speakers (CTL-014).
- Settings: Speech page (SET-001, -008..-011, -013); `.speak.jsonc`, precedence, bad values, no
  reload (SET-002..-007, -012, -014).

## Key facts

Mods (a Claude Code plugin whose `hooks/hooks.json` names a TS/JS hooks module):
- Run in CLI ≥ 2.1.287, desktop Code tab ≥ 2.1.286, VS Code ≥ 2.1.299; not in desktop WSL/SSH or
  cloud-only setups [docs mods/overview]. Desktop ships its own Claude Code copy (`/status` shows it)
  and installs plugins through its Plugin manager UI, not `/plugin` [docs desktop, reference.md].
- Not sandboxed; Anthropic can turn installed mods off remotely [docs mods/overview, troubleshoot].
  API changes between builds: desktop's older bundled 2.1.209 had no `ui.render` [local].
- Render sites [docs mods/reference, types]: `AssistantMessage` (each reply block, all surfaces,
  `onScreen`), `AskUserQuestion` (tree above the dialog, 48 rows desktop / 12 terminal),
  `BesidePrompt` (desktop Code tab, fullscreen terminal, ≥ 2.1.331), `AbovePrompt`, `Pane` (desktop
  also as widget), `CommandOutput`, `StatusLine` (terminal); `ContextMenu` (desktop right-click on a
  row, selection, link or code) is in [types] but not yet in the docs' table.
- Events [types, docs mods/events]: `session.append` (every response block, `agentId` on subagents),
  `turn.complete` (`answer`, `reason` answer/aborted/refusal/error, `agentId`), `turn.step` (stream),
  `prompt.submit`, `tool.call` (AskUserQuestion input), `session.attach/detach`, `session.state`
  (busy/waiting/idle), `command.run`, `config.*`, `classic.<SettingsHookEvent>`.
- Commands [docs mods/api]: `$.command.register` + `command.run`; `{}` prints nothing;
  `{ text, isTextDisplayOnly: true }` shows text Claude never reads (≥ 2.1.326); `immediate: true`
  runs while Claude works. Listed in desktop's slash menu (`CommandRow`) [types].
- Reach [types]: `$.process.run/spawn/open` (no shell; children end at unload, reload, session exit);
  `$.http.fetch(url, { socketPath })` over a Unix socket; `$.ui.selection()` (desktop page selection,
  fullscreen terminal); `$.store` (shared by sessions, 4 MiB); `$.fs`; `${CLAUDE_PLUGIN_DATA}` kept
  across updates; `userConfig` → `/config` rows. `$.audio.speak` uses the platform synthesizer and
  `$.audio.play` is silent in a Linux terminal, so Piper stays.

Classic settings hooks (reference only; the user chose a mod): run in desktop local sessions too
("Hooks … defined in settings apply to both") [docs desktop]. `Stop.last_assistant_message`,
`Interrupt` (Esc), `StopFailure`, `MessageDisplay` (per streamed message), `UserPromptSubmit` block,
PreToolUse `AskUserQuestion`, `agent_id` on subagent tool events [docs hooks].

Desktop: Linux app is beta, Ubuntu 22.04+ / Debian 12+, updates through apt; Code tab needs a paid
plan [docs desktop-linux, desktop-quickstart]. Sessions are sidebar tabs, split view (last clicked
pane has focus) or windows; no focus signal is documented for hooks or mods; the app itself sends an
OS notification when a session you aren't viewing finishes [docs desktop]. No built-in read-aloud
documented, but one line says theme sound waits while "a reply read aloud is in progress" [docs
mods/interface] → check S9.

Transcripts: `~/.claude/projects/<project>/<session>.jsonl`, one line per content block [local];
the format "changes between versions" [docs sessions] → not relied on.

## Feasibility matrix

Y possible · P partly or differs · N no hook · ? needs a check below. M = mod, D = shared daemon.

| Feature | Desktop | CLI | How / limit |
|---|---|---|---|
| Opt-in per project READ-001 | Y | Y | session cwd / project dir |
| Modes first/full READ-020 | Y | Y | `turn.complete.answer` = the final message's text only (S7) |
| Mode all READ-020/009 | Y | Y | `session.append` `response` rows, one per block, as each ends (S6) |
| Text cleanup READ-003 | Y | Y | port `proseBlocks`/`speakable` |
| Skip subagents/failed/interrupted READ-004 | Y | Y | `agentId`, `turn.complete.reason` |
| Only viewed session READ-005 | Y | P | desktop: switching tabs detaches the left session and attaches the shown one within 0.4 s; split view keeps both attached (S2); CLI: terminal focus only |
| One voice across sessions READ-006 | Y | Y | D owns the player; `$.http.fetch` over its Unix socket works, no prompt (S4) |
| Stop rules, prompt stops, cut-in READ-021/008/022 | Y | Y | `prompt.submit` + D queue (ADR 0003 logic) |
| Speeds, voices, fallbacks, local READ-011/012/013/023/027 | Y | Y | Piper → ffmpeg → pw-play in D |
| Asked-for readings cut in READ-014 | Y | Y | |
| Question + recommended READ-025 | P | P | all questions + `(Recommended)` labels in `tool.call` input; no re-render or event on switching question tabs → later questions can't follow the user (S8) |
| Answered question stops READ-016 | Y | Y | answer: `tool.call` settles; dismiss: no settle, but `session.state` leaves `waiting` and a `tool-result` row lands (S8) |
| Other sessions' questions READ-017 | Y | P | `session.state` `waiting` + detached = not on screen (S2, S8) |
| Subagent questions READ-018 | N/A | N/A | a general-purpose subagent has no AskUserQuestion tool, so it can't ask (S8); other agent types not tried |
| Reloads keep reading READ-019 | Y | Y | daemon started from the mod (`sh -c 'setsid -f …'`) outlived 5 sessions and a mod hot reload (S3) |
| Secondary voice for updates READ-026/029/030/031 | Y | Y | text row, then tool_use row (≠ AskUserQuestion) 0.01–0.2 s later = update (S6, S1) |
| Asked-for update keeps its voice READ-028 | Y | Y | a reply block's `requestId` is `<message id>-t<n>`, matching the stored message (S1) |
| `/speak …` CTL-012 | Y | Y | `$.command.register`, `immediate: true` |
| Nothing in chat CTL-002 | P | Y | CLI: `{}` leaves nothing; desktop: no output and no turn, but the typed `/cmd` line stays as a user bubble and goes to the model as a local command (S5, S1) |
| Replay last reply CTL-003 | Y | Y | `$.session.messages()` |
| Header speaker CTL-004 | P | P | no title-bar site; desktop: `AbovePrompt` band works (user dislikes it), `BesidePrompt` gets 0 columns and its floating Box didn't show, a pane opened as `widget` still docks (S1) |
| Palette commands CTL-005 | P | P | no plugin palette → slash commands |
| Read selection CTL-006/010 | Y | P | desktop right-click gives the selected text and its reply (S1); CLI fullscreen only |
| Speaker next to Quote CTL-007 | P | N | desktop right-click row works on a reply and a selection (S1); no floating button |
| Speaker under replies CTL-008 | P | P | own 🔊 under each reply block works on desktop and terminal (S1); on desktop it can show only on hover (keyed Box, `display: "none"`, `hover: { display: "flex" }`), checked by the user; the app's own icon row has no site |
| `/speak init` CTL-009, reset CTL-013 | Y | Y | `$.fs` |
| Question + answer speakers CTL-014 | P | P | button above the dialog works on desktop and terminal (S1, S8); not on answer rows |
| Settings page SET-001/008..011/013 | P | P | `/cmd` opens a pane docked right with a working `Select` (S1); `userConfig` rows in `/config` |
| `.speak.jsonc` + precedence SET-002..007/012/014 | Y | Y | read on each use |
| Linux / PipeWire HOST-005 | Y | Y | unchanged |

No hook found: floating speaker on a selection; speakers on each answer row; a session-header
button; which question of a multi-question dialog is on screen. Out of reach as documented: SSH,
WSL and cloud sessions.

## Plan / Checklist

- [x] Feature inventory from prd/
- [x] Docs + types pass, matrix above
- [x] CLI checks, Claude Code 2.1.347, throwaway mod + stub daemon (logs only, no sound), `claude -p` and an interactive session driven with `screen`:
  - [x] S3 daemon via `$.process.run(["sh","-c","setsid -f bun daemon.ts > log 2>&1 < /dev/null"])` survived every session exit and a mod hot reload; the reloaded mod found it running
  - [x] S4 `$.http.fetch("http://daemon/…", { socketPath })` works with no prompt; events that fire before `session.start` has started the daemon (first `session.state`) fail, so start it early or buffer
  - [x] S5 interactive `/cmd` answering `{}`: nothing on screen, nothing in the transcript, no turn; `{ text }` (with or without `isTextDisplayOnly`) shows `plugin: text` and stores a `local_command` row. `prompt.submit` does not fire for a registered command (so no drop route). In `-p` the typed line is stored as two user rows
  - [x] S6 per message: `thinking` row, `text` row, then `tool_use` row ~0.2 s later, `tool-result` row, final `text` row; each lands as it ends
  - [x] S7 `turn.complete.answer` holds only the final message's text (not the text before tools); `reason` `answer`; a dismissed question ends `answer` with `""`
  - [x] S8 `tool.call` input has every question with header, options (label, description, `(Recommended)` in the label), `multiSelect`; answering settles the call with `answers` keyed by question; dismissing never settles it (turn ends, `tool-result` row + "[Request interrupted by user for tool use]" note); `session.state` is `waiting`/`input needed` while open; the `AskUserQuestion` render site drew our button above the dialog and did not re-run on switching question tabs. A general-purpose subagent has no AskUserQuestion tool (its `ToolSearch` found none); subagent turns and rows carry `agentId`; a background subagent's report ends the main turn first and arrives as a new main turn
  - [x] `AssistantMessage` site drew our button under the reply in the terminal; `onScreen` absent there (as documented)
- [x] Desktop checks, claude-desktop 19.9903.1 (its Claude Code 2.1.345), mod loaded with `CLAUDE_CODE_PLUGIN_DIRS`, user clicking:
  - [x] S1 draws and clicks reach the mod: 🔊 under each reply block (update and final), right-click row on a reply and on a selection (selected text + reply id), button above the question dialog, `/spike` in the slash menu, docked pane with a `Select`. Not shown: `BesidePrompt` (0 columns; a floating Box at the top right drew nothing), a pane opened with `placement: "widget"` (docks anyway; no Minimize on plugin panes). No title-bar or right-sidebar site. `AbovePrompt` band works; the user dislikes it
  - [x] S2 each desktop session runs its own Claude Code process; switching tabs raises `session.detach` on the left one and `session.attach` on the shown one within 0.4 s; in split view both stay attached and clicking between panes raises nothing; `onScreen` absent; `$.ui.open` at `session.start` fails "no surface is attached" until `session.attach`
  - [x] S5 on desktop: a command answering `{}` starts no turn and prints nothing, but the typed `/spike …` line stays as a user bubble and is stored as a local command the model reads (the model confirmed it saw command names only)
  - [x] S9 the desktop app has its own "Read aloud" icon in each reply's action row (on click, natural voice) and Settings > Voice: spoken language, style, speed; not in the docs. Whether it runs locally: not checked. No automatic reading, updates or questions seen
- [x] Results into the matrix; durable facts to `memory/`; ADR 0009 (mod + shared daemon)
- [x] Report; the user answered the open choices

## Current state

Feasibility pass done: docs, types, CLI checks (2.1.347) and desktop checks (claude-desktop
19.9903.1, Claude Code 2.1.345), results in the checklist and matrix; the user's choices are in
Decisions. Throwaway mod and daemon stopped; `~/.claude/settings.json` restored. The Claude
Code PRD entries are written and approved by the user (2026-12-27). Next: T-011 (shared speech
daemon), then the Claude Code mod, terminal first.

## Decisions (task-local)

All by the user, 2026-12-15:
- Build the Claude Code port on a mod, not classic settings hooks (ADR 0009).
- Playback in a shared speech daemon (`packages/core`), not inside each session (ADR 0009).
- Record the pass here; run the hands-on checks; the user installed the desktop app.
- Keep our own speaker under replies on desktop, shown on hover only, next to the app's built-in
  "Read aloud" (local Piper voice, updates in the secondary voice); the reveal delay is accepted.
- No header speaker (CTL-004) on Claude Code; the user stops any reading with `/speak stop`.
- CLI "only the viewed session": in the agent view, the session that is opened; in the single
  view, the running session; plus terminal focus where Claude Code can tell it.
- One settings file shared by all hosts.
- Build order: shared speech daemon first (T-011), then the Claude Code mod; OpenCode moves onto
  the daemon in T-011.
- Shared settings file: `~/.config/agent-aloud/settings.json`, filled once from
  `~/.config/opencode/speak.json` where that exists.
- Draft the Claude Code PRD entries here, as Proposed, for the user to approve; close T-010 after.

By the user, 2026-12-27:
- All ten drafted entries approved (READ-032, READ-033, CTL-015..CTL-019, SET-015, SET-016, HOST-007).
- The mod covers the terminal first; desktop extras (right-click menu, hover speaker) are a later task.

## Blockers / open questions

- CLI "viewed session" (decided below) needs a check before it is built: whether opening a
  session in the agent view raises `session.attach` / changes `e.props.view`, and whether
  `EngineState.focus` reports terminal focus in the user's terminal.
- Later questions of a multi-question dialog: settled by READ-033 (only the first is read).

## Risks

- Mod API is new and changes between builds: set a minimum Claude Code version and test on updates.
- Anthropic can switch installed mods off remotely; then nothing reads.
- Desktop on Linux is beta.

## Verification

- `bun tools/agent-hooks/taskcheck.ts` clean.
- Every Y/P/N cell cites [docs], [types], [local] or a check; `?` cells left only where the desktop
  app is needed.
- Checks ran without sound; nothing under `packages/**` or `tools/**` changed.

## Key files

- `prd/*.md`: the requirements the matrix covers
- `docs/decisions/0002-opencode-plugin-architecture.md`: why a separate speech service was expected
- `packages/opencode/index.ts`: reading, queue and Piper logic to move into the daemon later
