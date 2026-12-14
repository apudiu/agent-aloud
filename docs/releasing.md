# Releasing

One semver version for the whole repo; tags `vX.Y.Z`. Release only when the user asks.

## Choosing the version

- Patch (`0.1.1`): fixes only.
- Minor (`0.2.0`): new features or settings, backward compatible.
- Major (`1.0.0`): a breaking change to settings files, commands or install steps. While on `0.x`, a
  breaking change bumps the minor version.

## Steps

1. Check: no open task for the release is `in progress`; `bun install` and `bun run build` succeed;
   `bun tools/agent-hooks/taskcheck.ts` is clean.
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and add a new empty
   `## [Unreleased]` above it. Add the compare links at the bottom:
   `[Unreleased]: https://github.com/apudiu/agent-aloud/compare/vX.Y.Z...HEAD` and
   `[X.Y.Z]: https://github.com/apudiu/agent-aloud/compare/vPREV...vX.Y.Z` (first release:
   `.../releases/tag/vX.Y.Z`).
3. Set `"version": "X.Y.Z"` in the root `package.json` and in every `packages/*/package.json`.
4. Commit: `chore(release): vX.Y.Z`.
5. Tag: `git tag -a vX.Y.Z -m "vX.Y.Z"`.
6. Push the commit and the tag: `git push origin HEAD vX.Y.Z`.
7. Create the GitHub Release from the tag, with that version's CHANGELOG section as the notes:
   `gh release create vX.Y.Z --title vX.Y.Z --notes-file <section>`.

Each step that writes to git or GitHub (4–7) needs the user's go in that message.
