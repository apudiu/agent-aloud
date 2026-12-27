# T-014 · OpenCode one-line install

Status: in progress
Owner: @apudiu
Started: 2026-12-27 · Updated: 2026-12-27
Dashboard: [progress.md](./progress.md)

## Goal

One `opencode plugin add` command installs agent-aloud in OpenCode from GitHub (HOST-010).

## Context

`opencode plugin add 'github:owner/repo#ref::path:packages/opencode'` is the documented form for a folder of a
repo. It fails today on the `workspace:*` dependency, and the built files aren't in git. Same approach as
HOST-009: commit the build, with a test that compares it with the source.

## Plan / Checklist

- [x] Prototype in a scratch copy, installed into a throwaway home
- [x] Bundle the server part with core, and the daemon; commit the build; test
- [x] README, AGENTS, CHANGELOG
- [x] Code review skipped: packaging only, no change to what the plugin does
- [x] `bun run check`
- [ ] The user installs it from GitHub (`#dev`) in the desktop app: reading, buttons, Settings > Speech

## Current state

Works from a git copy in a sealed sandbox: 0.3 s, 188 KB, and an OpenCode server read a reply with a stand-in
voice. Not tested: the desktop part from an installed copy. Next: commit and push when the user asks, then the user
installs it.

## Decisions (task-local)

- User, 2026-12-27: a one-line install for OpenCode, before the desktop extras.

- Everything is bundled, `@opencode/plugin` too: as a dependency it pulled in 152 MB.
- The scripts are named `bundle`: npm builds a git package that has a `build` script, which fails outside the repo.

## Blockers / open questions

- none

## Verification

- An install from a git copy into a throwaway home, then a real reading with a stand-in voice.

## Key files

- `packages/opencode/package.json`, `packages/opencode/index.ts`, `packages/core/src/client.ts`
