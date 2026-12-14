# Contributing to agent-aloud

Thanks for helping. Bug reports, fixes, docs, tested-on reports and support for more agent tools are all
welcome.

## Contents

- [Before you start](#before-you-start)
- [Set up](#set-up)
- [Make a change](#make-a-change)
- [Pull request checklist](#pull-request-checklist)
- [Using AI](#using-ai)
- [License](#license)
- [Code of conduct](#code-of-conduct)

## Before you start

- **Branch from `dev` and open pull requests against `dev`** (the default branch). `main` only changes
  at releases.
- **Bug fixes and docs:** open a pull request directly.
- **New features, settings, commands or behavior changes:** open an issue first. What agent-aloud does is
  decided in [`prd/`](prd/README.md), and the maintainer agrees on it before code is written.
- **Bugs:** include what you did, what happened, what you expected, and your versions (OS, PipeWire,
  OpenCode, Piper, voice).

## Set up

Follow [Install](README.md#install) in the README, pointing OpenCode at your clone. Then:

| Task | Command |
| --- | --- |
| Install dependencies | `bun install` |
| Everything CI checks | `bun run check` |
| Type check | `bun run typecheck` |
| Unit tests | `bun test` |
| Build | `bun run build` |
| Lint | `bun run lint` |

- Bun only: don't use npm, pnpm or yarn. Pin new dependencies to an exact version.
- OpenCode reloads the server part (`packages/opencode/index.ts`) on save; rebuild after editing the
  desktop part (`packages/opencode/src/gui.tsx`).
- To test without sound, point `piper` in `~/.config/opencode/speak.json` at a stand-in script that
  prints silence.

## Make a change

- [`AGENTS.md`](AGENTS.md) holds the repository's conventions (layout, comments, commit style); they
  apply to people and coding agents alike.
- **Behavior changes** add or update a requirement in `prd/`, following
  [its conventions](prd/README.md#conventions), with status `Proposed`; the maintainer approves it.
  Never change or reuse an existing requirement ID.
- **`tasks/`** is the maintainer's working state. You don't need to create or edit task files.
- Don't commit anything personal or machine-local: home paths (use `~`), user or machine names, tokens,
  logs or local settings.

## Pull request checklist

- [ ] `bun run check` passes (CI runs the same checks and must pass before merging).
- [ ] New or changed behavior has unit tests wherever testing it is feasible.
- [ ] The description says how you tested it, and on which versions (OS, OpenCode, Piper, voice). If you
      confirmed a version not listed, update [Tested with](README.md#tested-with).
- [ ] User-facing changes have a line under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md).
- [ ] Behavior changes add or update a `prd/` requirement, marked `Proposed`.

## Using AI

AI tools are welcome.

- **You own every line.** Review, test and understand everything you submit; if you can't explain a
  change without the AI, don't send it.
- **Say so in the pull request description:** which tool you used and what it did.
- **A person stays in the loop.** Pull requests opened by an agent on its own, without a person who
  reviewed and tested the change, are closed.
- **Keep commits free of AI traces:** no `Co-Authored-By` lines for AI tools, no "Generated with" lines.
  Disclosure goes in the pull request description.

Pull requests that don't follow this may be closed without review.

## License

By contributing, you agree that your contributions are licensed under the repository's
[MIT License](LICENSE). There is no contributor agreement to sign.

## Code of conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
