<!--
Per-task handoff file. Copy to tasks/T-NNN-<slug>.md (take the next free ID from
`bun tools/agent-hooks/taskcheck.ts` and set `Highest task ID` in progress.md to it). A fresh agent on
another machine must be able to resume from this file alone. Keep it under 300 lines. When the task
ships: add its entry under "Unreleased" in CHANGELOG.md if users notice the change, move durable gotchas
to memory/ and decisions to docs/decisions/, commit this file in its final state, then delete it and its
dashboard row in a second commit.
-->

# T-NNN · <task title>

Status: planned <!-- planned | in progress | blocked | in review | deferred -->
Owner: @<github-handle>
Started: YYYY-MM-DD · Updated: YYYY-MM-DD
Dashboard: [progress.md](./progress.md)

## Goal

What "done" looks like, in 1–3 sentences.

## Context

Why this task exists, constraints, links to prd/ IDs, ADRs and docs. Enough for a cold start.

## Plan / Checklist

- [ ] step
- [x] done step _(commit <sha>)_

## Current state

Where things stand, what the last session left, and the exact next action. Replace, don't append.

## Decisions (task-local)

Choices for this task only. Durable decisions go to docs/decisions/ (link the ADR here).

- Chose X over Y because Z.

## Blockers / open questions

- none

## Verification

How to prove it works end to end (commands + expected output).

## Key files

- `path/to/file`: role
