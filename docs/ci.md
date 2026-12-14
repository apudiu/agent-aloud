# CI and merge protection

## What CI checks

`.github/workflows/ci.yml` runs one job, `check`, on every pull request and every push to `main`, on
`ubuntu-26.04` with the Bun version in `.bun-version`:

| Step | Command |
|---|---|
| Install from lockfile | `bun install --frozen-lockfile` |
| Type check | `bun run typecheck` |
| Unit tests | `bun run test` |
| Build | `bun run build` |
| Task and PRD lint | `bun run lint` |

`bun run check` runs the same checks locally. Actions are pinned by full commit SHA with the version in a
comment; to bump one, look up the new tag's commit and replace both.

## Protecting `main` (one-time, by the maintainer)

A branch ruleset makes `main` accept changes only through pull requests whose `check` passes. The
`check` name appears in the list only after the workflow has run once, so push the workflow first.

1. On GitHub, open the repository → **Settings** → in the sidebar under "Code, planning, and
   automation", **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**.
2. **Ruleset name**: `main`. **Enforcement status**: Active.
3. **Bypass list** → **Add bypass** → select **Repository admin** → **Add Selected**; leave it on
   "Always allow", so you can still push to `main` directly.
4. **Target branches** → **Add a target** → **Include default branch**.
5. Under **Branch protections**, turn on:
   - **Restrict deletions**
   - **Block force pushes**
   - **Require a pull request before merging**, with **Required approvals** set to 1 and **Dismiss stale
     pull request approvals when new commits are pushed** on.
   - **Require status checks to pass** (shown as "Require status checks before merging" in the docs):
     turn on **Require branches to be up to date before merging**, then add the check `check` (source
     GitHub Actions) and click **+**.
6. Click **Create**.

To check it: open a pull request; its page should list `check` as required and block merging until it
passes and the pull request is approved.

Reference: GitHub Docs, "Creating rulesets for a repository" and "Available rules for rulesets".
