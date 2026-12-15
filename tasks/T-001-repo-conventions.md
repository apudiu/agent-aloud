# T-001 · Repo and working conventions

Status: in review
Owner: @apudiu
Started: 2026-12-14 · Updated: 2026-12-15
Dashboard: [progress.md](./progress.md)

## Goal

agent-aloud has its working conventions in the repo: AGENTS.md, task tracking, memory, ADRs, prd/,
release process, commit style, editor and Bun pins, and agent hooks for Claude Code and OpenCode. What's
already built is written down as prd/ requirements, ADRs and memory facts.

## Context

The OpenCode plugin was built first, without conventions, then moved into this repo
(`packages/opencode`). The conventions follow the user's existing working style, adapted to a small
public tool. All choices below were made by the user (2026-12-14); nothing decided by the agent.

## Plan / Checklist

- [x] Task file + dashboard (this file)
- [x] AGENTS.md (real file) + CLAUDE.md containing `@AGENTS.md`
- [x] .editorconfig, .bun-version 1.4.5, `packageManager` pin
- [x] tasks/: template, dashboard, lifecycle
- [x] MEMORY.md + memory/ seeded with gotchas found while building (7 facts)
- [x] docs/decisions/: template + ADRs 0001–0007 backfilled from this build
- [x] prd/: README + reading, controls, settings, hosts, backfilled
- [x] CHANGELOG.md (Keep a Changelog) + docs/releasing.md
- [x] tools/agent-hooks/: taskcheck, session brief, task nudge, stop reminder (lib + README)
- [x] .opencode/plugins/agent-hooks.ts, verified live (brief seen by the model, nudge in the tool
  result, stop reminder set)
- [x] .claude/settings.json hooks; scripts verified with sample hook input
- [x] Claude Code hooks verified in a real session: the SessionStart brief reached the model in a
  Claude Code 2.1.347 session in this repo (2026-12-15); the task nudge and stop reminder were not
  seen in a real session (their scripts were verified with sample input)
- [x] User confirmed the agent-added items (see Decisions)

## Current state

Done. The last check, deferred by the user 2026-12-14 until Claude Code work started, passed on
2026-12-15: a Claude Code session in the repo showed the session brief. Task nudge and stop reminder
not yet seen live in Claude Code.

## Decisions (task-local)

All by the user, 2026-12-14:

- Adopt: task tracking, memory, ADRs, prd/, task flow, agent hooks, commit style, .editorconfig +
  .bun-version. Not adopted: dev/main branch model, "record every question on disk" rule.
- AGENTS.md is the real file; CLAUDE.md only contains `@AGENTS.md`.
- Never commit or push unless the user asks in that message. No AI-tool traces in commits, code or docs.
- Releases: one version for the whole repo; semver; tag `vX.Y.Z`; CHANGELOG.md in Keep a Changelog
  format; a release moves Unreleased to the version, bumps the version, tags, and creates the GitHub
  Release with those notes. Only when asked.
- Hooks for Claude Code and OpenCode: session brief, task nudge, consistency lint, stop reminder. No
  compaction hooks.
- Task flow: independent plan and code review by a separate agent only for risky or complex work.
- prd/ split: reading.md (READ), controls.md (CTL), settings.md (SET), hosts.md (HOST).
- Backfill PRD requirements, ADRs and memory facts from what's built.
- Task IDs start at T-001 (this task). Caps: dashboard ~80 lines, task file 300 lines.
- Commit style `type(scope): T-NNN summary`; types feat, fix, docs, refactor, test, chore; scopes
  opencode, core, claude-code, codex, tasks, docs, prd, memory, tools, release.
- Bun pinned to 1.4.5 (latest; this machine has 1.4.4 and upgrades).
- prd/ follows industry conventions (user, 2026-12-14): ISO/IEC/IEEE 29148:2018 §5.2.8 (IDs never
  changed or reused, even when deleted) and EARS wording with shall/should/may; core attributes per
  requirement (ID, statement, rationale, priority Must/Should/Could, status Proposed/Approved/
  Implemented/Verified/Retired, source, verification test/demonstration/inspection/analysis); each
  requirement as a heading + attribute table; IDs `AREA-NNN` zero-padded; no-reuse enforced by a
  registry of highest IDs in prd/README.md + retired tombstones + a lint check.
- Confirmed by the user 2026-12-14 (proposed by the agent): the "never decide for the user" rule, the
  Comments section, the silent-testing rule, starting at 0.5.0 (user changed it from 0.1.0), the version bump rules in
  docs/releasing.md, the PRD attribute values and Rules lines, hook scripts in Bun TypeScript.

## Blockers / open questions

- none

## Verification

- `bun tools/agent-hooks/taskcheck.ts` prints no warnings and the next free ID (T-002).
- A new Claude Code and OpenCode session in this repo shows the session brief.

## Key files

- `AGENTS.md`, `CLAUDE.md`: agent instructions
- `tasks/`, `MEMORY.md`, `memory/`, `docs/decisions/`, `prd/`, `CHANGELOG.md`, `docs/releasing.md`
- `tools/agent-hooks/`, `.claude/settings.json`, `.opencode/plugins/agent-hooks.ts`
