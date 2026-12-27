---
name: claude-code-desktop-session-model
description: In the Claude desktop app (Linux 19.9903.1, Claude Code 2.1.345) each Code session is its own Claude Code process; tab switches raise session.detach/attach; where a mod can and can't draw; the app has its own per-reply Read aloud.
metadata:
  type: reference
---

Checked in T-010. See [[claude-code-mod-reading-events]].

- Each Code session runs its own Claude Code process (own mod instance). Switching tabs raises
  `session.detach` in the session left and `session.attach` in the one shown, within 0.4 s; split
  view keeps both attached and clicking between panes raises nothing. `session.start` has
  `surface: null`; `$.ui.open` fails "no surface is attached" until `session.attach`.
- Draws: a button under each reply block (hover-only works: keyed Box, inner Box `display: "none"`
  with `hover: { display: "flex" }`; the app shows it after a visible delay, and hover props have
  no timing control), a right-click row (`ContextMenu`, with the selected text
  and the reply's id), a tree above the question dialog, the `AbovePrompt` band, a pane docked right.
- Doesn't draw: `BesidePrompt` got 0 columns and a floating Box showed nothing; `placement:
  "widget"` still docks; no title-bar or right-sidebar site, and no site in a reply's own icon row
  (copy, branch, pin, Read aloud); plugin panes have no Minimize.
- The app has its own "Read aloud" icon in each reply's action row and Settings > Voice (language,
  style, speed); undocumented; not checked whether it runs locally.
- Load a dev mod in desktop sessions with `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`
  `env`; only new sessions pick up edits.
