// The settings pane's rows (CTL-019), worded as on OpenCode's Settings page.
import type { Settings } from '../types'

export interface Row {
  key: string
  label: string
  value: string
  options: { value: string; label: string }[]
  // The value to save for a picked option.
  parse(picked: string): string | number | boolean
}

const text = (picked: string) => picked
const SAME = 'Same as primary'

const choice = (key: string, label: string, value: string, options: [string, string][]): Row => ({
  key,
  label,
  value,
  options: options.map(([value, label]) => ({ value, label })),
  parse: text,
})
const onOff = (key: string, label: string, value: boolean): Row => ({
  ...choice(key, label, value ? 'on' : 'off', [['on', 'On'], ['off', 'Off']]),
  parse: (picked) => picked === 'on',
})
const speed = (key: string, label: string, value: number, speeds: number[], first: [string, string][] = []): Row => ({
  ...choice(key, label, String(value), [...first, ...speeds.map((s): [string, string] => [String(s), `${s}x`])]),
  parse: Number,
})

export function rows(now: Settings): Row[] {
  const names = (list: string[]) => list.map((name): [string, string] => [name, name])
  // A default voice that isn't installed is still the one in effect.
  const voices = now.voices.includes(now.voice) ? now.voices : [now.voice, ...now.voices]
  // An option needs a value of its own, and an empty one may read as none.
  const secondary = choice('secondaryVoice', 'Secondary voice', now.secondaryVoice || 'same', [
    ['same', SAME],
    ...names(now.voices.filter((name) => name !== now.voice)),
  ])
  return [
    choice('mode', 'Read aloud', now.mode, [
      ['first', 'First paragraph of the final reply'],
      ['full', 'Full final reply'],
      ['all', "Every message as it's written"],
    ]),
    choice('interrupt', 'Stop reading when', now.interrupt, [
      ['both', 'A new message or your prompt'],
      ['model', 'A new message from the model'],
      ['user', 'You send a prompt'],
      ['never', 'Never'],
    ]),
    onOff('finishParagraph', 'Finish the paragraph first', now.finishParagraph),
    choice('voice', 'Primary voice', now.voice, names(voices)),
    speed('speed', 'Primary voice speed', now.speed, now.speeds),
    { ...secondary, parse: (picked) => (picked === 'same' ? '' : picked) },
    speed('secondarySpeed', 'Secondary voice speed', now.secondarySpeed, now.speeds, [['0', SAME]]),
    onOff('openOnly', "Only the session you're viewing", now.openOnly),
    onOff('announceQuestions', 'Announce questions in other sessions', now.announceQuestions),
    onOff('replyButton', 'Speaker under replies', now.replyButton),
    onOff('answerButton', 'Speaker on questions', now.answerButton),
  ]
}
