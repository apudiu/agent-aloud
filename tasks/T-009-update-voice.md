# T-009 · Secondary voice for progress updates

Status: in review
Owner: @apudiu
Started: 2026-12-14 · Updated: 2026-12-14
Dashboard: [progress.md](./progress.md)

## Goal

When a secondary voice is set, the agent's progress updates are read in it, and the final reply,
questions and everything else in the primary voice. Both voices can be picked on the Speech page, and
the page explains how to get more voices.

## Context

- Requirements: READ-026 (update rule), READ-027 (missing voices), READ-028 (asked-for readings),
  READ-029 (failed or interrupted), READ-030 (3 s limit), SET-010 (voice rows), SET-011 (download
  help), SET-012 (`secondaryVoice` key, `""` = same as primary), READ-031, SET-013, SET-014
  (secondary speed, `secondarySpeed` key; user, 2026-12-14). READ-012 is the primary voice.
- Update rule (user, 2026-12-14): a message's next action decides. Next is a non-question tool →
  update; a question → final; end of turn → final; the step ends with `tool-calls` and nothing came
  after the text → update.
- OpenCode 2.5.1 events (`@opencode/schema` event manifest): `session.text.ended`
  (`assistantMessageID`, `ordinal`, `text`), `session.tool.input.started` (`assistantMessageID`,
  `name`), `session.step.ended` (`assistantMessageID`, `finish`), `session.step.failed`,
  `session.execution.*`. One step is one assistant message. Updates are only read automatically in
  `all` mode (READ-020).
- `text.ended` may arrive after the `tool.input.started` that follows it (unverified, non-Anthropic
  providers): keep the tools seen per message and classify a late text against them.
- Reply speaker: the app (2.5.1) builds `data-timeline-part-id` as `${messageID}:text:${n}`, `n`
  counting only text contents; text contents have no `id`, so they match by position.
- The server plugin's session API has `context` but no `message`, so asked-for readings classify from
  `ctx.session.context`.
- `rpc.ts` schemas set `additionalProperties: false`: `project` must list `secondaryVoice`, `say`
  must list `partID`, or the desktop silently loses the project overrides.
- Speed presets were timed for Amy (ADR 0004); other voices may run faster or slower.
- Installed for testing: `en_GB-southern_english_female-low` (16 kHz).

## Plan / Checklist

- [x] Pure classifier (`kindOf`, `partKind`), exported, used by the live path and the `say` RPC.
- [x] Voices: `secondaryVoice` in `Config` and `ProjectSettings` (installed or `""`); `appVoice`
  falls back to Amy; `secondaryOf` resolves file over app, none when equal to the primary.
  `/speak init` writes it (commented out when unset); reset clears it.
- [x] Live path: `shared.steps` per assistant message with text/tool marks by event ID; `hold`,
  `settle`, `closeSession`, `dropHeld`; 3 s limit; classification events handled before the owner
  and open-only checks.
- [x] RPCs: `voices`, `voice`/`setVoice`, `secondaryVoice`/`setSecondaryVoice`; `say` takes
  `partID`; `project` lists `secondaryVoice`.
- [x] Desktop: reply speaker, selection speaker and palette command send the part ID; Speech page
  rows "Primary voice", "Secondary voice", "More voices" with links; search entries.
- [x] Tests (64 pass); `bun run check` passes; CHANGELOG; memory note `opencode-update-or-final`.
- [x] Independent code review and its fixes: finished steps kept 10 s for slower instances, Stop drops
  waiting messages, timer guarded, wait counted from the event, test hold 100 ms, oldest-first eviction,
  fewer config reads, speaker lookup yields to a later stop, secondary select default; tests added.
- [x] Speech page checked on screen by the user (after the "Same as primary" fix).
- [x] Open choices settled (READ-027, SET-010 wording).
- [x] Secondary voice speed (READ-031, SET-013, SET-014): setting, `secondarySpeed` key, RPCs, page
  row; "Speed" renamed "Primary voice speed"; tests (71 pass).
- [x] Both voices by ear in one real turn (user, 2026-12-14); PRD statuses set.

## Approved copy

- Primary voice: "Reads final replies, questions and anything else that isn't an update."
- Secondary voice: "Reads the agent's progress updates: the messages it writes before using a tool.
  Same as primary reads everything in one voice."
- More voices: "Listen to voices and find their names at rhasspy.github.io/piper-samples. Download
  the voice's .onnx and .onnx.json files from huggingface.co/rhasspy/piper-voices into <voicesDir with
  ~>, then reopen this page."

## Current state

Done; `bun run check` passes (71 tests). The user heard an update in the secondary voice and the final
reply in the primary one. Still Implemented, not yet checked by the user: READ-028 (speaker under an
update), SET-011 ("More voices" row), SET-013 (secondary speed by ear).

## Decisions (task-local)

- Keep `voice` as the primary key so existing settings files keep working.
- A selection that spans messages takes the voice of the message it starts in.
- A project file voice that isn't installed falls back to the app's (user, 2026-12-14; READ-027).
- Picking the secondary voice as the primary resets the secondary (user, 2026-12-14; SET-010).
- No hold when no secondary voice is in use, so nothing changes for users without one.
- Held texts live in `shared` so a reload keeps them (READ-019) and instances don't read them twice.

## Blockers / open questions

- none

## Verification

- Unit tests: text→tool, text→question, text→question→tool, text→tool→question, trailing text in a
  `tool-calls` step, late `text.ended`, `step.failed`, interrupted, 3 s limit, session switch while
  held, two instances, no hold without a secondary voice, voice fallbacks, project `secondaryVoice`
  (installed, `""`, missing), `project` RPC schema, part ID parsing, `say` without `partID`.
- `bun run check`.
- Stand-in `piper` logging `--model`: a real turn with updates, a final reply, and a question.
- By ear (tell the user first): one real turn in `all` mode.

## Key files

- `packages/opencode/index.ts`: config, event loop, RPC handlers
- `packages/opencode/rpc.ts`: RPC schema
- `packages/opencode/src/gui.tsx`: Speech page, speaker buttons
- `packages/opencode/index.test.ts`: tests
