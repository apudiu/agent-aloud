import { expect, mock, test } from 'claude-code/testing'

import { rows } from '../hooks/settings'

// The test environment has it; its types don't.
declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown

const QUESTIONS = [{ question: 'Which?', header: 'H', options: [{ label: 'Red (Recommended)', description: 'Warm' }, { label: 'Blue' }] }]

const FULL = { columns: 100, rows: 40, isFullscreen: true }

// Stands for Claude Code and the daemon beneath the mod; answers what was sent to the daemon.
function engine(on: any, messages: object[] = [], settings: object = {}) {
  const sent: { path: string; body: any }[] = []
  const answer = (value: unknown) => () => ({ value })
  on('ui.render', { component: 'AssistantMessage' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', answer({ command: 'speak' }))
  on('process.hookEnv', answer({ CLAUDE_PID: '1', CLAUDE_PLUGIN_ROOT: '/mod' }))
  on('process.run', answer({ exitCode: 0, stdout: '/tmp/speech', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }))
  on('session.id', answer('s'))
  on('session.root', answer('/p/sub'))
  on('session.messages', answer(messages))
  on('vcs.detect', () => ({
    vcs: 'git', root: '/p', mainRoot: '/main', revision: null, branch: null, defaultBranch: null, remote: null,
  }))
  on('ui.log', answer(undefined))
  on('http.fetch', (_: any, e: any) => {
    const path = new URL(e.url).pathname
    if (e.init?.body) sent.push({ path, body: JSON.parse(e.init.body) })
    const text = path === '/hello' ? JSON.stringify({ protocol: 1, version: 99, draining: false }) : path === '/settings' ? JSON.stringify(settings) : ''
    return { value: { status: text ? 200 : 204, ok: true, headers: {}, text } }
  })
  return sent
}
const settled = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
}
const events = (sent: { path: string; body: any }[]) =>
  sent.filter(({ path }) => path === '/session').map(({ body }) => body.event)

test('the speaker under an update reads it as one', async ($, on) => {
  mock.clock(on)
  const sent = engine(on, [
    { role: 'user', text: 'go', toolUses: [] },
    { role: 'assistant', text: 'Looking.', toolUses: [], uuid: '10000000-aaaa-4bbb-8ccc-dddddddddddd' },
    { role: 'assistant', text: '', toolUses: [{ tool: 'Bash' }], uuid: 'u2' },
    { role: 'user', text: '', toolUses: [], uuid: 'u3' },
    { role: 'assistant', text: 'Done.', toolUses: [], uuid: 'u4' },
  ])
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
  for (const [requestId, text] of [['10000000-aaaa-4bbb-8ccc-000000000000', 'Looking.'], ['u4', 'Done.']] as const) {
    const ui = await $.ui.mount({ plugin: 'agent-aloud', component: 'AssistantMessage', requestId, surface: 'terminal', viewport: FULL, props: { text, isFirstOfReply: true } })
    expect(await ui.find({ type: 'Text', text: /engine/ })).toBeDefined()
    await ui.press({ key: 'speaker' })
    await ui.unmount()
  }
  await settled(() => events(sent).length === 2)
  expect(events(sent)).toEqual([
    { type: 'read', id: '10000000-aaaa-4bbb-8ccc-', text: 'Looking.', update: true },
    { type: 'read', id: 'u4', text: 'Done.', update: false },
  ])
  expect(sent.find(({ path }) => path === '/session')!.body.session).toEqual({ id: 's', root: '/p', project: '/main' })
})

test('the speaker above a question reads it', async ($, on) => {
  mock.clock(on)
  const sent = engine(on)
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'agent-aloud',
    component: 'AskUserQuestion', requestId: 'q1', surface: 'terminal', viewport: FULL,
    props: { tool: 'AskUserQuestion', questions: QUESTIONS, tool_use_id: 'q1' },
  })
  await ui.press({ key: 'speaker' })
  await settled(() => events(sent).length === 1)
  expect(events(sent)[0]).toEqual({
    type: 'read-question', id: 'q1', question: 'Which?',
    answers: [{ label: 'Red (Recommended)', description: 'Warm' }, { label: 'Blue' }],
  })
  await ui.unmount()
})

test('no speaker where the terminal reports no clicks', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'agent-aloud', component: 'AssistantMessage', requestId: 'u1', surface: 'terminal',
    viewport: { ...FULL, isFullscreen: false }, props: { text: 'Hi.', isFirstOfReply: true },
  })
  expect(await ui.find({ key: 'speaker' })).toBeUndefined()
  await ui.unmount()
})

test('nothing is added or sent outside the terminal', async ($, on) => {
  const sent = engine(on)
  await $.session.start({ cwd: '/p', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'agent-aloud', component: 'AssistantMessage', requestId: 'u1', surface: 'desktop', props: { text: 'Hi.', isFirstOfReply: true } })
  expect(await ui.find({ key: 'speaker' })).toBeUndefined()
  await ui.unmount()
  expect(sent).toEqual([])
})

test('`/speak settings` opens a pane whose picks are saved', async ($, on) => {
  mock.clock(on)
  const view = {
    mode: 'all', interrupt: 'model', finishParagraph: false, voice: 'one', speed: 1.4, secondaryVoice: '', secondarySpeed: 0,
    openOnly: true, announceQuestions: true, streaming: true, replyButton: true, answerButton: true,
    voices: ['one', 'two'], speeds: [1, 1.4, 2], voicesDir: '~/voices',
  }
  const sent = engine(on, [], view)
  const opened: string[] = []
  on('ui.open', (_: any, e: any) => (opened.push(e.id), { value: { isPlaced: true } }))
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
  await settled(() => false)
  await $.command.run({ command: 'speak', args: 'settings' } as any)
  expect(opened).toEqual(['speech'])
  const ui = await $.ui.mount({
    plugin: 'agent-aloud', component: 'Pane', requestId: 'speech', surface: 'terminal',
    props: { title: 'Speech', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect(await ui.find({ type: 'Text', text: /What is read where/ })).toBeDefined()
  // One line each in the narrow pane beside a fullscreen conversation.
  for (const { about } of rows(view)) expect(about.length > 0 && about.length <= 45).toBe(true)
  await ui.select({ key: 'speed', value: '2' })
  await ui.select({ key: 'secondaryVoice', value: 'two' })
  await ui.select({ key: 'secondaryVoice', value: 'same' })
  await ui.select({ key: 'openOnly', value: 'off' })
  await settled(() => events(sent).length === 4)
  expect(events(sent)).toEqual([
    { type: 'set', key: 'speed', value: 2 },
    { type: 'set', key: 'secondaryVoice', value: 'two' },
    { type: 'set', key: 'secondaryVoice', value: '' },
    { type: 'set', key: 'openOnly', value: false },
  ])
  await ui.unmount()
})

test("a prompt from the phone is the user's; a notification isn't (READ-040)", async ($, on) => {
  mock.clock(on)
  const sent = engine(on)
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'done', wait: false, origin: { kind: 'task-notification' } } as any)
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'bridge' } } as any)
  await settled(() => events(sent).some(({ type }) => type === 'prompt'))
  // `active` comes again with each connection.
  expect(events(sent).map(({ type }) => type).filter((type) => type !== 'active')).toEqual(['prompt'])
})

test('`/speak selection` reads what is selected, or says how to select (CTL-021)', async ($, on) => {
  mock.clock(on)
  const sent = engine(on, [
    { role: 'assistant', text: 'Looking.', toolUses: [], uuid: 'u1' },
    { role: 'assistant', text: '', toolUses: [{ tool: 'Bash' }], uuid: 'u2' },
  ])
  let selected: object | undefined
  const toasts: string[] = []
  on('ui.selection', () => ({ value: selected as any }))
  on('ui.toast', (_: any, e: any) => (toasts.push(e.text), { value: undefined }))
  await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
  const run = () => $.command.run({ command: 'speak', args: 'selection' } as any)
  await run()
  expect(toasts.length).toBe(1)
  for (selected of [{ text: 'Look', requestId: 'u1' }, { text: 'across rows' }]) await run()
  await settled(() => events(sent).length === 2)
  expect(events(sent)).toEqual([
    { type: 'read', id: 'selection', text: 'Look', update: true },
    { type: 'read', id: 'selection', text: 'across rows', update: false },
  ])
})
