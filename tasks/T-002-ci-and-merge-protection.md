# T-002 · CI checks and merge protection

Status: in progress
Owner: @apudiu
Started: 2026-12-14 · Updated: 2026-12-14
Dashboard: [progress.md](./progress.md)

## Goal

Every pull request and push to `main` runs CI (lockfile install, type check, unit tests, build,
task + PRD lint), and `main` only accepts changes through pull requests whose checks pass. The README
shows status badges.

## Context

The repo is public and open to contributions (CONTRIBUTING.md); nothing checked a change before it
landed. There were no tests and the code had never been type-checked. The GitHub CLI isn't installed, so
repository settings are applied by the user from written steps.

## Plan / Checklist

- [x] Pin versions: actions by commit SHA, typescript, Bun types
- [x] `tsconfig.json` + `typecheck` script; fix the type errors it finds
- [x] Unit tests (`bun test`): text cleanup, `.speak.jsonc` parsing and validation, speed table, lint
- [x] `.github/workflows/ci.yml`
- [x] README badges
- [x] `docs/ci.md`: ruleset steps for the user
- [x] Update AGENTS.md, CONTRIBUTING.md and README commands
- [x] Verify locally: `bun run check` passes; plugin reloads in OpenCode with no errors
- [x] CI green on GitHub (first run on `b28819f`: all steps passed, 11 s)
- [x] User applied the ruleset; verified through the API (deletion, force push, PR with 1 approval +
  dismiss stale, required check `check` from GitHub Actions, branches up to date)
- [ ] A test pull request shows `check` as required and blocks merging until it passes and is approved

## Current state

Pushed (`b28819f`); CI green; ruleset active on main and verified through the API. Next: a test
pull request to confirm `check` shows as required; then ship this task.

## Decisions (task-local)

All by the user, 2026-12-14:

- CI runs: install from lockfile, build, task + PRD lint, type check, unit tests.
- Merge protection: a ruleset on `main` requiring pull requests whose checks pass and are up to date
  with `main`; force pushes and deletion blocked; the user is on the bypass list.
- Actions pinned by full commit SHA, version in a comment.
- The user applies the GitHub settings from steps in docs/ci.md.
- README badges: CI status, license MIT, version, tested with OpenCode 2.5.1, platform Linux, Bun.
- Pull requests need 1 approving review; new commits dismiss it.
- New or changed behavior needs unit tests wherever testing is feasible (PR checklist + AGENTS.md).
- Pins: actions/checkout v7.0.1 `3d3c42e5aac5ba805825da76410c181273ba90b1`, oven-sh/setup-bun v2.2.0
  `0c5077e51419868618aeaa5fe8019c62421857d6`, runner `ubuntu-26.04` (matches the tested OS),
  typescript 7.0.2, @types/bun 1.4.5.

## Blockers / open questions

- none

## Verification

- `bun run typecheck`, `bun test`, `bun run build`, `bun tools/agent-hooks/taskcheck.ts` pass locally.
- The CI run on GitHub is green, and a pull request shows the required check.

## Key files

- `.github/workflows/ci.yml`, `tsconfig.json`, `**/*.test.ts`, `docs/ci.md`, `README.md`
