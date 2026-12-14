# Product requirements

What agent-aloud must do and why. How it's built → `docs/decisions/`. What's being worked on →
`tasks/`.

## Vision

Hear what your coding agent says without reading the screen, with a voice that runs on your own
machine.

## Areas and ID registry

The highest ID ever assigned per prefix. Take the next number above it, then update this table in the
same change. The lint (`bun tools/agent-hooks/taskcheck.ts`) checks the files against it.

| File | Prefix | Covers | Highest ID |
|---|---|---|---|
| [reading.md](reading.md) | READ | What is read, when, how it's cleaned up, what stops it, speed and voice | READ-019 |
| [controls.md](controls.md) | CTL | Commands, buttons and selection reading | CTL-011 |
| [settings.md](settings.md) | SET | App settings, project file, precedence | SET-009 |
| [hosts.md](hosts.md) | HOST | Which agent tools and platforms are supported | HOST-006 |

## Conventions

Based on ISO/IEC/IEEE 29148:2018 (requirements engineering) and EARS (Easy Approach to Requirements
Syntax).

### IDs

- Format `AREA-NNN`, zero-padded (`READ-001`). A prefix is 2–5 capital letters, one per area file.
- An ID is never changed and never reused, even after its requirement is retired. Retiring keeps the
  entry in place as a tombstone with status `Retired` and a reason; it is never deleted.
- Changing a requirement's meaning retires it and adds a new ID; rewording that keeps the meaning edits
  it in place.
- New area: copy `_TEMPLATE.md`, choose an unused prefix, add a registry row starting at 000.

### Wording (EARS)

One requirement per entry, using one of these patterns ("agent-aloud" is the system name):

| Pattern | Form |
|---|---|
| Always | agent-aloud shall <response>. |
| Event | When <trigger>, agent-aloud shall <response>. |
| State | While <state>, agent-aloud shall <response>. |
| Feature | Where <feature is on>, agent-aloud shall <response>. |
| Unwanted | If <unwanted case>, then agent-aloud shall <response>. |
| Complex | Where/While/When/If clauses combined, in that order. |

`shall` is mandatory, `should` a goal, `may` an option. No vague words ("fast", "easy", "etc.");
state what, never how.

### Attributes

Every requirement is a heading `### AREA-NNN · <short name>`, its statement, and this table:

| Attribute | Values |
|---|---|
| Rationale | Why it's needed |
| Priority | Must, Should, Could |
| Status | Proposed, Approved, Implemented, Verified, Retired |
| Source | Who decided and when, with the task ID if any |
| Verification | Test, Demonstration, Inspection or Analysis, and how |

Status: `Proposed` (suggested, not decided), `Approved` (decided, not built), `Implemented` (built, not
yet verified), `Verified` (verified by its method), `Retired` (kept as a tombstone).

### Use

- Cite IDs in code comments, task files and commits ("implements READ-010").
- Every requirement comes from a user decision; agents propose (`Proposed`), the user approves.
