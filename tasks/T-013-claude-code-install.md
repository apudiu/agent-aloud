# T-013 · Install as a Claude Code plugin

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

One `/plugin install` line installs agent-aloud in Claude Code from GitHub (HOST-009).

## Context

HOST-008, HOST-009. The repo is its own marketplace. An installed plugin is a copy of `packages/claude-code`
alone, with no build step, so the built daemon must be in git.

## Plan / Checklist

- [x] `.claude-plugin/marketplace.json`; PRD
- [x] Commit `dist/daemon.ts.js`; a test compares it with a fresh build
- [x] README, releasing steps, AGENTS, CHANGELOG
- [x] Installed copy reads a reply in a real isolated session
- [x] `bun run check`
- [x] Daemon tests that failed now and then: three races in the tests themselves, none in the daemon
- [x] The user installs it from GitHub (`#dev`), not from the local folder; `/speak on` works without a restart
- [x] The plain GitHub line can only be checked after a release: now a step in `docs/releasing.md`

## Current state

Done: the user installed it from `dev` on GitHub and heard a reply from the installed copy.

## Decisions (task-local)

- User, 2026-12-27: commit the built file rather than publish to npm; no `/speak setup` for Piper; this before
  the desktop extras.

- User, 2026-12-27: tests the install from GitHub, not from the local folder; the README covers both apps.
- `apudiu/agent-aloud#dev` is the documented way to install from a branch, so the test needs no release.
- OpenCode's `plugin add` with a GitHub path fails on `workspace:*` (tried in a throwaway home).

## Blockers / open questions

- none

## Verification

- An install into a separate Claude configuration, with a silent stand-in voice.
- User: installs from GitHub and hears a reply.

## Key files

- `.claude-plugin/marketplace.json`, `packages/claude-code/dist/daemon.ts.js`, `packages/core/src/mod.test.ts`
