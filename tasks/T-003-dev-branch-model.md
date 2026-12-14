# T-003 · dev branch model

Status: in progress
Owner: @apudiu
Started: 2026-12-14 · Updated: 2026-12-14
Dashboard: [progress.md](./progress.md)

## Goal

All development happens on `dev`; `main` only receives `dev` through a pull request at each release.
CI, docs and contributor instructions say so, and GitHub is configured to match.

## Context

`main` got a ruleset in T-002 (pull request + `check` + 1 approval, admin bypass). The maintainer wants a
development branch in front of it.

## Plan / Checklist

- [x] Create `dev` from `main` locally
- [x] CI also runs on pushes to `dev`
- [x] AGENTS.md: branch model
- [x] CONTRIBUTING.md: branch from and target `dev`
- [x] docs/releasing.md: release = changelog + version on `dev`, pull request `dev` → `main`, tag on `main`
- [x] docs/ci.md: `dev` ruleset (light) and default branch steps for the user
- [ ] Push `dev` (needs the user's go), then the user sets the default branch and the `dev` ruleset

## Current state

All repo changes made on local `dev` (with T-002's close-out); `bun run check` passes. Nothing committed.
Next: the user's go to commit + push `dev`; then the user follows docs/ci.md → Branch model (retarget
the `main` ruleset to `main` first, then default branch `dev`, then the `dev` ruleset).

## Decisions (task-local)

All by the user, 2026-12-14:

- Develop on `dev`; contributors' pull requests target `dev`.
- `dev` is GitHub's default branch.
- `dev` protection is light: block force pushes and deletion only; CI runs on every push and pull
  request but nothing is required.
- `dev` reaches `main` through a pull request `dev` → `main`, whose `check` must pass (the maintainer
  bypasses the approval).
- Merge `dev` to `main` at each release, then tag on `main`.

## Blockers / open questions

- none

## Verification

- CI runs on a push to `dev`; GitHub shows `dev` as default; the `dev` ruleset blocks a force push.

## Key files

- `.github/workflows/ci.yml`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/releasing.md`, `docs/ci.md`
