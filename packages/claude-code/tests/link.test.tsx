import { expect, test } from 'claude-code/testing'

// The test environment has it; its types don't.
declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A daemon whose answers a test changes as it goes; waits pass quickly.
function daemon(on: any) {
  const events: any[] = []
  const control = {
    events,
    types: () => events.map(({ type }) => type),
    // What `/hello` says, or undefined for nobody there.
    hello: { protocol: 1, version: 99, draining: false } as object | undefined,
    // The status for `/session`, or the error it breaks with.
    answer: 200 as number | string,
    // Whether it says it reads the message being written.
    begun: false,
    hasBun: true,
    toasts: [] as string[],
    streams: 0,
    // A line for the event stream, which ends after it; undefined ends it empty.
    line: undefined as string | undefined,
    // Keeps streams open until there is a line.
    holds: false,
  }
  const value = (value: unknown) => () => ({ value })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', value({ command: 'speak' }))
  on('process.hookEnv', value({ CLAUDE_PID: '1', CLAUDE_PLUGIN_ROOT: '/mod' }))
  on('process.run', (_: any, e: any) => ({
    value: {
      exitCode: e.argv.length > 3 && !control.hasBun ? 3 : 0,
      stdout: '/tmp/speech', stderr: '', isStdoutTruncated: false, isStderrTruncated: false,
    },
  }))
  on('session.id', value('s'))
  on('session.root', value('/p'))
  on('vcs.detect', () => null)
  on('ui.log', value(undefined))
  on('ui.toast', (_: any, e: any) => (control.toasts.push(e.text), { value: undefined }))
  on('clock.sleep', async (_: any, e: any) => (await wait(Math.min(e.ms, 40)), { value: undefined }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('command.run', () => ({}))
  on('http.fetch', async (_: any, e: any) => {
    const path = new URL(e.url).pathname
    const reply = (status: number, text = '') => ({ value: { status, ok: status < 300, headers: {}, text } })
    if (!control.hello) return { deny: 'ECONNREFUSED' }
    if (path === '/hello') return reply(200, JSON.stringify(control.hello))
    if (path === '/events') {
      control.streams++
      do await wait(30)
      while (control.holds && !control.line)
      const { line } = control
      control.line = undefined
      return reply(200, line ? `${line}\n` : '')
    }
    if (path !== '/session') return reply(204)
    if (typeof control.answer === 'string') {
      events.push(JSON.parse(e.init.body).event)
      return { deny: control.answer }
    }
    if (control.answer === 200) events.push(JSON.parse(e.init.body).event)
    return reply(control.answer, control.answer === 200 ? JSON.stringify({ reply: true, answer: true, begun: control.begun }) : '')
  })
  return control
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i++) await wait(5)
  expect(check()).toBe(true)
}
const begin = ($: any) => $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
const type = ($: any) => $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
const end = ($: any, answer: string) => $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })

test('a new daemon hears which tab is used before what waited for it', async ($, on) => {
  const at = daemon(on)
  await begin($)
  await type($)
  await until(() => at.types().includes('prompt'))
  at.answer = 503
  at.hello = { protocol: 1, version: 99, draining: true }
  await end($, 'Done.')
  await wait(100)
  at.events.length = 0
  at.answer = 200
  at.hello = { protocol: 1, version: 99, draining: false }
  await until(() => at.types().includes('turn-end'))
  expect(at.types()[0]).toBe('active')
})

test('a message sent over a connection that broke is not sent again', async ($, on) => {
  const at = daemon(on)
  await begin($)
  at.answer = 'ECONNRESET: The socket connection was closed unexpectedly.'
  await end($, 'Done.')
  await wait(300)
  expect(at.types().filter((type) => type === 'turn-end').length).toBe(1)
})

test("Stop elsewhere takes back readings that wait here, not what the user set (READ-036)", async ($, on) => {
  const at = daemon(on)
  at.holds = true
  await begin($)
  await until(() => at.streams > 0)
  at.answer = 503
  at.hello = { protocol: 1, version: 99, draining: true }
  await end($, 'Done.')
  await $.command.run({ command: 'speak', args: 'speed 2' } as any)
  at.line = '{"stopped":"other"}'
  await until(() => at.line === undefined)
  await wait(60)
  at.answer = 200
  at.hello = { protocol: 1, version: 99, draining: false }
  await until(() => at.types().includes('speak'))
  // The end of the turn still ends its messages (READ-042), but isn't one to read.
  expect(at.events.filter(({ type }) => type === 'turn-end').map(({ ok }) => ok)).toEqual([false])
})

test('without Bun it says so once, and connects when a daemon turns up (HOST-008)', async ($, on) => {
  const at = daemon(on)
  at.hello = undefined
  at.hasBun = false
  await begin($)
  await until(() => at.toasts.length > 0)
  await wait(150)
  expect(at.toasts.length).toBe(1)
  at.hello = { protocol: 1, version: 99, draining: false }
  await until(() => at.streams > 0)
})

// READ-042
const chunks = (on: any, list: (string | object)[]) =>
  on('turn.step', async function* () {
    let ref = 0
    for (const item of list) yield typeof item === 'string' ? { kind: 'text', ref: ++ref, index: 0, text: item } : { ref: ++ref, ...item }
    return { turnId: 't', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
const step = async ($: any, agentId?: string) => {
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1, ...(agentId ? { agentId } : {}) }));
}
const writing = (events: any[]) => events.filter(({ type }) => type === 'writing')

test('a message is sent on each time another paragraph begins, and each block of text is a message', async ($, on) => {
  const at = daemon(on)
  at.holds = true
  at.begun = true
  chunks(on, ['One.', '\n', '\n', 'T', 'wo.\n\n', '```\n', 'x', { kind: 'text', index: 1, text: 'One.\n\n1. a' }, { kind: 'text', index: 1, text: 'b' }])
  await begin($)
  await type($)
  await until(() => at.types().includes('prompt'))
  await step($)
  await until(() => writing(at.events).length === 3)
  expect(writing(at.events).map(({ text }) => text)).toEqual(['One.\n\nT', 'One.\n\nTwo.\n\n```\nx', 'One.\n\n1. a'])
  const [first, second, again] = writing(at.events)
  expect(first.id === second.id && again.id !== first.id).toBe(true)
  // A daemon started since learns that it was begun.
  expect(first.begun).toBeUndefined()
  expect(second.begun).toBe(true)
})

test("a subagent's messages aren't sent while they are written, nor any without a daemon", async ($, on) => {
  const at = daemon(on)
  at.holds = true
  chunks(on, ['One.\n\nTwo'])
  await begin($)
  await type($)
  await until(() => at.types().includes('prompt'))
  await step($, 'agent')
  await end($, 'done')
  await until(() => at.types().includes('turn-end'))
  expect(writing(at.events)).toEqual([])
})

test('a daemon started in mid-message is told of every later part that the message was begun', async ($, on) => {
  const at = daemon(on)
  at.holds = true
  // Only the first daemon knows the message; the next one takes over after the first part.
  Object.defineProperty(at, 'begun', { get: () => writing(at.events).length === 1 })
  chunks(on, ['One.\n\nTwo', '.\n\nThree.', '\n\nFour.', '\n\nFive.'])
  await begin($)
  await type($)
  await until(() => at.types().includes('prompt'))
  await step($)
  await until(() => writing(at.events).length === 4)
  expect(writing(at.events).map(({ begun }) => begun)).toEqual([undefined, true, true, true])
})

test('an update that Claude Code shows as a summary is a message; other thinking stays private (READ-043)', async ($, on) => {
  const at = daemon(on)
  at.holds = true
  on('session.append', (_: any, e: any, next: any) => next(e))
  on('ui.render', { component: 'AssistantMessage' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  chunks(on, [{ kind: 'tool', index: 1, id: 'c', name: 'Bash' }])
  await begin($)
  await type($)
  await until(() => at.types().includes('prompt'))
  const think = (uuid: string, thinking: string) =>
    $.session.append({
      message: { role: 'assistant', content: [{ type: 'thinking', thinking, signature: 's' }] },
      door: 'response', origin: { kind: 'model', model: 'm' }, uuid,
    } as any)
  const draw = async (id: string, props: object) => {
    const ui = await $.ui.mount({ plugin: 'agent-aloud', component: 'AssistantMessage', requestId: id, surface: 'terminal', props: { isFirstOfReply: true, ...props } } as any)
    await ui.unmount()
  }
  await step($)
  // A row's own ID, and the one a long or resumed session draws it under.
  const ids = (n: number) => [`${n}0000000-aaaa-4bbb-8ccc-dddddddddddd`, `${n}0000000-aaaa-4bbb-8ccc-000000000000`] as const
  const [short, long, early, old] = [ids(1), ids(2), ids(3), ids(4)]
  await think(ids(5)[0], 'Hm.')
  await think(short[0], 'Checking the build.')
  await draw(short[0], { text: 'Checking the build.', isSummary: true })
  await think(long[0], 'Next, the tests.')
  await draw(long[1], { text: 'Next, the tests.', isSummary: true })
  // Drawn again, and one from before this turn.
  await draw(long[1], { text: 'Next, the tests.', isSummary: true })
  await draw(old[1], { text: 'Long ago.', isSummary: true })
  // Drawn before its row is heard of.
  await draw(early[1], { text: 'Early.', isSummary: true })
  await think(early[0], 'Early.')
  await end($, '')
  await until(() => at.types().includes('turn-end'))
  expect(at.events.filter(({ type }) => type === 'text').map(({ text }) => text)).toEqual(['Checking the build.', 'Next, the tests.', 'Early.'])
})
