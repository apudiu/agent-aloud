// The settings pane's rows (CTL-019), worded as on OpenCode's Settings page.
import type { Settings } from '../types'

export interface Row {
  key: string
  label: string
  // One line under it, saying what it does; the pane may be only 47 columns wide.
  about: string
  value: string
  options: { value: string; label: string }[]
  // The value to save for a picked option.
  parse(picked: string): string | number | boolean
}

const text = (picked: string) => picked
const SAME = 'Same as primary'

const choice = (key: string, label: string, about: string, value: string, options: [string, string][]): Row => ({
  key,
  label,
  about,
  value,
  options: options.map(([value, label]) => ({ value, label })),
  parse: text,
})
const onOff = (key: string, label: string, about: string, value: boolean): Row => ({
  ...choice(key, label, about, value ? 'on' : 'off', [['on', 'On'], ['off', 'Off']]),
  parse: (picked) => picked === 'on',
})
const speed = (key: string, label: string, about: string, value: number, speeds: number[], first: [string, string][] = []): Row => ({
  ...choice(key, label, about, String(value), [...first, ...speeds.map((s): [string, string] => [String(s), `${s}x`])]),
  parse: Number,
})

export function rows(now: Settings): Row[] {
  const names = (list: string[]) => list.map((name): [string, string] => [name, name])
  // A default voice that isn't installed is still the one in effect.
  const voices = now.voices.includes(now.voice) ? now.voices : [now.voice, ...now.voices]
  // An option needs a value of its own, and an empty one may read as none.
  const secondary = choice('secondaryVoice', 'Secondary voice', 'Reads progress updates, before each tool.', now.secondaryVoice || 'same', [
    ['same', SAME],
    ...names(now.voices.filter((name) => name !== now.voice)),
  ])
  return [
    choice('mode', 'Read aloud', 'What is read where /speak is on.', now.mode, [
      ['first', 'First paragraph of the final reply'],
      ['full', 'Full final reply'],
      ['all', "Every message as it's written"],
    ]),
    onOff('streaming', 'Streaming read', 'Reads while writing, in the primary voice.', now.streaming),
    choice('interrupt', 'Stop reading when', 'What cuts off a reading; the rest waits.', now.interrupt, [
      ['both', 'A new message or your prompt'],
      ['model', 'A new message from the model'],
      ['user', 'You send a prompt'],
      ['never', 'Never'],
    ]),
    onOff('finishParagraph', 'Finish the paragraph first', 'Before a new message cuts in.', now.finishParagraph),
    choice('voice', 'Primary voice', 'Reads final replies and questions.', now.voice, names(voices)),
    speed('speed', 'Primary voice speed', 'From the next reading. Over 2x needs ffmpeg.', now.speed, now.speeds),
    { ...secondary, parse: (picked) => (picked === 'same' ? '' : picked) },
    speed('secondarySpeed', 'Secondary voice speed', "For updates, to match the voices' pace.", now.secondarySpeed, now.speeds, [['0', SAME]]),
    onOff('openOnly', "Only the session you're viewing", 'The tab you used last. Off reads every tab.', now.openOnly),
    onOff('announceQuestions', 'Announce questions in other sessions', 'Says "<session> has a question."', now.announceQuestions),
    onOff('replyButton', 'Speaker under replies', 'Shows 🔊 in fullscreen mode.', now.replyButton),
    onOff('answerButton', 'Speaker on questions', 'Shows 🔊 in fullscreen mode.', now.answerButton),
  ]
}
