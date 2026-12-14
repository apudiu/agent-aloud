---
name: opencode-copy-quote-markup
description: The reply and selection speakers find OpenCode's own buttons by markup (2.5.1), since no plugin hook exists there; the app clears the selection on mousedown, so injected buttons must act on pointerdown.
metadata:
  type: project
---

OpenCode's GUI plugin API has no hook for the row under a reply or for the selection toolbar (checked
in the 2.5.1 package types: only Command, Panel, SettingsPage, Slot with 4 sites, MenuItem,
TitlebarItem, ComposerPill, CodeBlock, CodeBlockAction, LinkHandler, Style, Theme, Server).

Found in the app bundle (`/opt/OpenCode/resources/app.asar`, extract with `@electron/asar`):
- each reply's copy row is `<div data-slot="text-part-copy-wrapper">` inside an element with
  `data-timeline-part-id`; the button's label is "Copy response".
- the Quote pill is a button whose text is "Quote" (English only), rendered a moment after the
  selection ends: wait for it before placing, or the speaker jumps.

The app clears the selection on mousedown, which hid the injected button before a click landed, so the
handler runs on `pointerdown` with `preventDefault()`. Recheck these markers after an app update.
