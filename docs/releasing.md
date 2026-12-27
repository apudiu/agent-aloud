# Releasing

One semver version for the whole repo; tags `vX.Y.Z`. Release only when the user asks.

## Choosing the version

- Patch (`0.1.1`): fixes only.
- Minor (`0.2.0`): new features or settings, backward compatible.
- Major (`1.0.0`): a breaking change to settings files, commands or install steps. While on `0.x`, a
  breaking change bumps the minor version.

## Between releases

Claude Code updates an installed copy only when the version changes. So a push to `dev` that changes what
the Claude Code plugin runs raises the patch version first, in the files of step 3. A release takes the version
`dev` has by then, or a higher one by the rules above, so released numbers can skip some.

## Steps

The maintainer works on `dev`; a release moves `dev` to `main` and tags it there.

1. On `dev`, merge in what contributors landed on `main` (`git fetch origin && git merge origin/main`;
   the `main` ruleset requires the pull request branch to be up to date). Then check: no open task for the release is `in progress`; `bun run check` passes.
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and add a new empty
   `## [Unreleased]` above it. Add the compare links at the bottom:
   `[Unreleased]: https://github.com/apudiu/agent-aloud/compare/vX.Y.Z...HEAD` and
   `[X.Y.Z]: https://github.com/apudiu/agent-aloud/compare/vPREV...vX.Y.Z` (first release:
   `.../releases/tag/vX.Y.Z`).
3. Set `"version": "X.Y.Z"` in the root `package.json` and in every `packages/*/package.json` and in
   `packages/claude-code/.claude-plugin/plugin.json`: Claude Code updates installed copies only when it changes.
4. In `.claude-plugin/marketplace.json`, set `"ref"` to `"main"`: installs from `main` take the plugin from the branch
   it names (a test checks this in the release pull request). Commit on `dev`: `chore(release): vX.Y.Z`, and push `dev`.
5. Open a pull request `dev` → `main` titled `Release vX.Y.Z`; merge it once `check` passes (the
   maintainer bypasses the approval).
6. Tag the merge on `main`: `git fetch origin && git tag -a vX.Y.Z -m "vX.Y.Z" origin/main`, then
   `git push origin vX.Y.Z`.
7. Create the GitHub Release from the tag, with that version's CHANGELOG section as the notes:
   `gh release create vX.Y.Z --title vX.Y.Z --notes-file <section>`.
8. On `dev`, set `"ref"` back to `"dev"`, commit and push, so `#dev` installs follow `dev` again.
9. Check that the README's install lines for Claude Code and OpenCode install the new version from `main`.

Each step that writes to git or GitHub (4–8) needs the user's go in that message.
