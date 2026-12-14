# ADR 0005: Reply and selection speakers placed by the app's markup

- **Status**: accepted
- **Date**: 2026-12-14 (built before T-001; recorded in T-001)
- **Scope**: the Copy-row and Quote speakers in `packages/opencode/src/gui.tsx`

## Context

The user wanted a speaker next to the Copy button under each reply and next to Quote on a text
selection. OpenCode 2.5.1's GUI plugin API has no hook for either place; per-message buttons are only
possible on code blocks. The alternatives were a palette command with a shortcut (supported API) or
asking OpenCode for a hook. The user first took the shortcut command, then asked for both buttons.

## Decision

- A `MutationObserver` finds `[data-slot=text-part-copy-wrapper]` rows and inserts a speaker after the
  copy button, copying its classes so it matches; clicking reads that part's rendered text (code and
  tables removed) through the `say` RPC.
- A floating button appears after the Quote pill (found by its "Quote" label), falling back to the end
  of the selection after 200 ms; it acts on `pointerdown` because the app clears the selection on
  mousedown.
- Both can be turned off (CTL-007, CTL-008) and overridden per project.

## Consequences

- An OpenCode update can silently move or break them; markers are recorded in
  [`memory/opencode-copy-quote-markup.md`](../../memory/opencode-copy-quote-markup.md). The Quote speaker works only with the English UI.
- Replace both with official hooks if OpenCode adds them.
