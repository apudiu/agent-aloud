# Agent hooks

Keep the task discipline in `AGENTS.md` for Claude Code and OpenCode. All checks live in `lib.ts`; the
hooks are thin wrappers. Every hook is warn-only and never blocks.

| Hook | Claude Code (`.claude/settings.json`) | OpenCode (`.opencode/plugins/agent-hooks.ts`) |
|---|---|---|
| Session brief: dashboard Now + active tasks, memory titles, lint; replaces reading `tasks/progress.md` and `MEMORY.md` | `SessionStart` → `claude-session-brief.ts` | `prompt` hook → instruction entry `agent-hooks.brief`, refreshed each prompt |
| Task nudge: code edited with no task in progress | `PreToolUse` (Write, Edit, MultiEdit) → `claude-task-nudge.ts` | `execute.after` on `edit`/`write` → appended to the tool result |
| Stop reminder: code changed, no in-progress task updated today | `Stop` → `claude-stop-reminder.ts` | `session.execution.succeeded` → instruction entry `agent-hooks.stop-reminder`, seen next turn |

`stagedcheck.ts` scans the lines a staged diff adds for home paths, emails, session IDs, tokens, AI
trailers and staged local settings files (exit 1 on a finding), so the full diff needn't be read before
a commit.

`taskcheck.ts` is the lint and prints the next free task ID; run it by hand or read its results in the
brief. Task findings are warnings; PRD ID registry findings (duplicates, gaps, IDs above
`prd/README.md`'s registry, unknown prefixes) are errors and exit 1.

ID discipline (`AGENTS.md` → Tasks):

- The next free task ID is the highest T-NNN in task files, the dashboard (including its
  `Highest task ID` line), the changelog and git history, plus one. The counter keeps an ID taken even
  when its task file is deleted before the commit lands; a task file above it is a warning.
- Uncommitted `prd/` changes whose Source or Status lines cite more than one task are a warning: their
  IDs are interleaving, so commit one task before the next takes IDs.

## Notes

- Implementation paths are `packages/**` and `tools/**`, except `*.md`.
- Claude Code runs project hooks once the folder is trusted.
- OpenCode loads the plugin for sessions in this repo; it shows nothing to the user directly, only to the
  model.
