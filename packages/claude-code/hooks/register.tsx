// Reads Claude Code's replies aloud. This module only reports what happens in the session; the speech
// daemon decides what is read (packages/core/src/session.ts). Terminal sessions only, for now.
import type { EngineInterface, Register } from 'claude-code'

import type { Settings } from '../types'
import { readSettings, report, setTitle, start, stop, type Answer } from './link'
import { rows } from './settings'

const playing = { plugin: 'agent-aloud', key: 'playing' } as const
const playingKey = { plugin: 'agent-aloud', key: 'playingKey' } as const
const usedAt = { plugin: 'agent-aloud', key: 'usedAt' } as const
const speakers = { plugin: 'agent-aloud', key: 'speakers' } as const
const settings = { plugin: 'agent-aloud', key: 'settings' } as const
const focus = { plugin: 'engine', key: 'focus' } as const

const COMMAND = 'speak'
const QUESTION = 'AskUserQuestion'
const PANE = 'speech'
const BOTH = { reply: true, answer: true }

// Set once the session is known to be one in a terminal; `claude -p` and other surfaces stay silent.
let isOn = false
// False for a background session, which the user is in only while its view has focus.
let isAttended = true
// The turn's last message, whose speaker shows the final reply being read.
let lastText: string | undefined
let openQuestion: string | undefined
// Thinking with text, by its row. Claude Code shows some as an update, marked "summary", and keeps the rest to
// itself; only drawing it tells which (READ-043). The value says whether the tool after it asks the user, once
// there is one.
const thoughts = new Map<string, { asks?: boolean }>()
// Summaries drawn before their row was heard of, by that row; ones from earlier turns stay here unused.
const drawnEarly = new Map<string, string>()

// This is now the tab the user is in (READ-037).
async function used($: EngineInterface) {
  const at = Date.now()
  report($, { type: 'active', at })
  await $.state.set(usedAt, at)
}

// Marks the speaker whose reading plays, and only redraws the two that change.
async function showPlaying($: EngineInterface, key: string) {
  const { value: old = '' } = await $.state.get(playingKey)
  if (old === key) return
  if (old) await $.state.set({ ...playing, id: old }, false)
  if (key) await $.state.set({ ...playing, id: key }, true)
  await $.state.set(playingKey, key)
}

// Draws every reply again, so only for a change.
async function showSpeakers($: EngineInterface, next: { reply: boolean; answer: boolean }) {
  const { value: now = BOTH } = await $.state.get(speakers)
  if (now.reply !== next.reply || now.answer !== next.answer) await $.state.set(speakers, next)
}

function reportSummary($: EngineInterface, id: string, text: string, { asks }: { asks?: boolean }) {
  thoughts.delete(id)
  report($, { type: 'text', id, text })
  // Drawn after the tool that says which voice reads it.
  if (asks !== undefined) report($, { type: 'tool', asks })
}

async function openSettings($: EngineInterface) {
  const now = await readSettings($)
  if (!now) return $.ui.toast("The speech settings can't be reached right now.")
  await $.state.set(settings, now)
  await $.ui.open({ id: PANE, title: 'Speech', focus: true, closeOnEscape: true, rows: 26 })
}

async function change($: EngineInterface, key: string, value: string | number | boolean) {
  await report($, { type: 'set', key, value })
  const now = await readSettings($)
  if (now) await $.state.set(settings, now)
}

// Names a row by the part of its ID that is the same everywhere: in a long or resumed session Claude Code draws
// it under an ID whose last group is the block's number, not the row's own.
const rowOf = (uuid: string) => uuid.slice(0, 24)

const textOf = (content: readonly { type: string; text?: unknown }[]) =>
  content
    .map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .filter((text) => text.trim())
    .join('\n\n')

async function lastReply($: EngineInterface): Promise<string> {
  const messages = await $.session.messages()
  return messages.findLast((message) => message.role === 'assistant' && message.text.trim())?.text ?? ''
}

// Whether the agent went on to use a tool after this message, which makes it an update (READ-026, READ-028).
async function isUpdate($: EngineInterface, uuid: string): Promise<boolean> {
  const messages = await $.session.messages({ last: 1000 })
  if (!Array.isArray(messages)) return false
  const at = messages.findIndex((message) => rowOf(message.uuid ?? '') === rowOf(uuid))
  if (at < 0) return false
  for (const message of messages.slice(at)) {
    if (message.role !== 'assistant') return false
    const tool = message.toolUses[0]
    if (tool) return tool.tool !== QUESTION
  }
  return false
}

// Reads what the user last selected with the mouse, which Claude Code only sees in fullscreen (CTL-021).
async function readSelection($: EngineInterface) {
  const selected = await $.ui.selection()
  if (!selected?.text.trim()) return $.ui.toast('Select some text to read aloud first. It needs fullscreen mode: /tui fullscreen')
  const { text, requestId } = selected
  report($, { type: 'read', id: 'selection', text, update: !!requestId && (await isUpdate($, requestId)) })
}

// The first question of the dialog, the one it opens with (READ-033).
function firstQuestion(questions: unknown): { question: string; answers: Answer[] } | undefined {
  const first = (Array.isArray(questions) ? questions[0] : undefined) as
    | { question?: unknown; options?: unknown }
    | undefined
  if (typeof first?.question !== 'string') return undefined
  const options = (Array.isArray(first.options) ? first.options : []) as { label?: unknown; description?: unknown }[]
  return {
    question: first.question,
    answers: options.map(({ label, description }) => ({
      label: String(label ?? ''),
      ...(typeof description === 'string' ? { description } : {}),
    })),
  }
}

function closeQuestion($: EngineInterface, id: string | undefined) {
  if (!id) return
  if (openQuestion === id) openQuestion = undefined
  report($, { type: 'question-closed', id })
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    if (e.surface !== 'terminal') return started
    isOn = true
    isAttended = (await $.process.hookEnv()).CLAUDE_CODE_SESSION_ATTENDED !== '0'
    await $.command.register({
      name: COMMAND,
      description: 'Read replies aloud in this project',
      argumentHint: 'on|off|again|selection|stop|speed <1-4>|mode first|full|all|init|reset|settings',
      immediate: true,
    })
    if ((await $.state.get(focus)).value === 'focused') await used($)
    void start($, {
      usedAt: (await $.state.get(usedAt)).value ?? 0,
      onState: (key) => showPlaying($, key),
      onSpeakers: (shown) => showSpeakers($, shown),
      onNoBun: () =>
        $.ui.toast("agent-aloud can't read replies aloud: Bun isn't installed. Get it at bun.sh.", { timeoutMs: 10_000 }),
    }).catch(() => {}) // Ends only when this copy of the module is unloaded.
    return started
  })

  on('state.set', { plugin: 'engine', key: 'focus' }, async ($, e, next) => {
    if (isOn && e.value === 'focused') await used($)
    return next(e)
  })

  on('session.end', ($, e, next) => {
    // Other reasons end the process, which the daemon sees by itself (READ-038).
    if (isOn && (e.reason === 'clear' || e.reason === 'resume')) {
      setTitle(undefined)
      report($, { type: 'left' })
    }
    return next(e)
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    if (e.session_title) setTitle(e.session_title)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // Notifications, schedules and other sessions send prompts too.
    // `bridge` is Remote Control (READ-040).
    const isUsers = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    if (isOn && isUsers && !e.isMeta && e.command?.name !== COMMAND) {
      if (isAttended || e.origin.kind === 'bridge') await used($)
      report($, { type: 'prompt' })
    }
    return next(e)
  })

  // The tool's name comes here as the model starts it. Its row and its call wait for the whole input,
  // which for a long file is later than a message may wait for its voice (READ-030).
  on('turn.step', async function* ($, e, next) {
    const step = next(e)
    if (!isOn || e.agentId) return yield* step
    // The agent goes on without a tool, as after a Stop hook: what it wrote was an update (READ-026).
    if (e.index === 0) thoughts.clear()
    if (e.index > 0) report($, { type: 'tool', asks: false, isNext: true })
    let message = { id: '', block: -1, text: '', paragraphs: 1 }
    for (;;) {
      const { done, value } = await step.next()
      if (done) return value
      // One comes before every block, also when a response that broke off is asked for again.
      if (value.kind === 'engine') message.block = -1
      if (value.kind === 'text') {
        if (value.index !== message.block) message = { id: crypto.randomUUID(), block: value.index, text: '', paragraphs: 1 }
        message.text += value.text
        // Another paragraph has begun, so the one before it is finished (READ-042).
        const paragraphs = message.text.split(/\n\s*\n/)
        if (paragraphs.length > message.paragraphs && /[a-z]/i.test(paragraphs.at(-1)!)) {
          message.paragraphs = paragraphs.length
          report($, { type: 'writing', id: message.id, text: message.text })
        }
      }
      if (value.kind === 'tool') {
        const asks = value.name === QUESTION
        for (const thought of thoughts.values()) thought.asks ??= asks
        report($, { type: 'tool', asks })
      }
      yield value
    }
  })

  on('session.append', { door: 'response' }, ($, e, next) => {
    // An API error is a reply by no model.
    if (isOn && !e.agentId && !(e.origin.kind === 'model' && e.origin.model === '<synthetic>')) {
      const text = textOf(e.message.content)
      if (text) {
        lastText = rowOf(e.uuid)
        report($, { type: 'text', id: lastText, text })
      } else if (e.message.content.some((block) => block.type === 'thinking' && block.thinking)) {
        const id = rowOf(e.uuid)
        const early = drawnEarly.get(id)
        if (early) reportSummary($, id, early, {})
        else thoughts.set(id, {})
        drawnEarly.delete(id)
      }
    }
    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    if (isOn && !e.agentId) {
      closeQuestion($, openQuestion)
      report($, { type: 'turn-end', ok: e.reason === 'answer', id: lastText, answer: e.answer })
      lastText = undefined
    }
    return next(e)
  })

  on('tool.call', { tool: QUESTION }, async ($, e, next) => {
    // Other mods ask the user things the same way.
    const asked = isOn && next.origin.plugin === 'engine' ? firstQuestion(e.questions) : undefined
    if (!asked) return next(e)
    const id = e.tool_use_id
    openQuestion = id
    report($, { type: 'question', id, ...asked, subagent: !!e.agentId })
    try {
      return await next(e)
    } finally {
      closeQuestion($, id)
    }
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const args = e.args.trim().toLowerCase()
    if (args === 'stop') stop($)
    else if (args === 'settings') await openSettings($)
    else if (args === 'selection') await readSelection($)
    else report($, { type: 'speak', args, lastReply: args === 'again' ? await lastReply($) : '' })
    // Answered by voice, so nothing is printed.
    return {}
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const id = rowOf(e.requestId)
    if (isOn && e.surface === 'terminal' && e.props.isSummary) {
      const thought = thoughts.get(id)
      if (thought) reportSummary($, id, e.props.text, thought)
      else {
        if (drawnEarly.size > 500) drawnEarly.clear()
        drawnEarly.set(id, e.props.text)
      }
    }
    const drawn = await next(e)
    // Outside fullscreen the terminal reports no clicks, so a speaker there would do nothing.
    if (e.surface !== 'terminal' || !e.viewport?.isFullscreen || !/[a-z]/i.test(e.props.text)) return drawn
    const { value: shown = BOTH } = await $.state.get(speakers)
    if (!shown.reply) return drawn
    const { Box, Button } = $.ui.resolve(e)
    const { value: isPlaying = false } = await $.state.get({ ...playing, id })
    const { text } = e.props
    return (
      <Box flexDirection="column">
        {drawn}
        <Box marginLeft={2}>
          <Button
            key="speaker"
            plain
            dimColor={!isPlaying}
            label={isPlaying ? '⏹' : '🔊'}
            onPress={async () => {
              if (isPlaying) stop($)
              else report($, { type: 'read', id, text, update: await isUpdate($, id) })
            }}
          />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    const drawn = await next(e)
    const id = e.props.tool_use_id
    const asked = e.surface === 'terminal' && e.viewport?.isFullscreen && id ? firstQuestion(e.props.questions) : undefined
    if (!asked || !id || e.surface !== 'terminal') return drawn
    const { value: shown = BOTH } = await $.state.get(speakers)
    if (!shown.answer) return drawn
    const { Box, Button } = $.ui.resolve(e)
    const { value: isPlaying = false } = await $.state.get({ ...playing, id: `question:${id}` })
    return (
      <Box flexDirection="column">
        <Button
          key="speaker"
          plain
          label={isPlaying ? '⏹' : '🔊'}
          onPress={() => {
            if (isPlaying) stop($)
            else report($, { type: 'read-question', id, ...asked })
          }}
        />
        {drawn}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Select, Text } = $.ui.resolve(e)
    const { value: now } = await $.state.get(settings)
    // Set before the pane opens.
    if (!now) return <Text> </Text>
    return (
      <Box flexDirection="column">
        {rows(now as Settings).map(({ key, label, about, value, options, parse }) => (
          <Box key={`${key}-row`} flexDirection="column">
            <Select key={key} label={label} value={value} options={options} onSelect={(picked) => change($, key, parse(picked))} />
            <Box marginLeft={2}>
              <Text dimColor>{about}</Text>
            </Box>
          </Box>
        ))}
        <Text dimColor>
          More voices: listen at https://rhasspy.github.io/piper-samples/ and put a voice's .onnx and .onnx.json files into{' '}
          {(now as Settings).voicesDir}, then open this again.
        </Text>
      </Box>
    )
  })
}
