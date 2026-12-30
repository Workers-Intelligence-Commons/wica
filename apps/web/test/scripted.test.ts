// The calls a Wicamarade makes from a script (ADR 0104) show as its own steps, and the script says
// true things while they run or wait for the person.

import { expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { awaitedIn, GIVE_TASK } from '../src/conversation/another.ts'
import { conversationView } from '../src/conversation/view.ts'
import { wholeConversation } from '../src/rooms/whole.ts'

let n = 0
const at = '2026-12-30T10:00:00.000Z'
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const text = (words: string) => [{ type: 'text', text: words }]
const begun = (mode = 'awaited') => [
  item({ kind: 'message', parts: text('Go') }),
  item({ kind: 'tool_call', callId: 's', tool: 'run_script', input: { script: '' }, mode }),
  ...(mode === 'background'
    ? [item({ kind: 'tool_result', callId: 's', output: text('Later'), receipt: true })]
    : []),
  item({ kind: 'script_started', callId: 's' }),
]
const call = (callId: string, tool = 'mail__send') =>
  item({ kind: 'function_call', callId, within: 's', tool, input: {} })
const paused = () => item({ kind: 'script_paused', callId: 's' })
const may = (callId: string, answer: string) =>
  item({ kind: 'permission', callId, answer, decidedBy: 'wica' })
const back = (callId: string) => item({ kind: 'tool_result', callId, output: text('ok') })

const see = (items: readonly Item[]) => {
  const view = conversationView(items, new Map())
  const states = Object.fromEntries(
    view.entries.flatMap((e) => (e.type === 'tool' ? [[e.callId, e.state]] : [])),
  )
  return { view, states }
}

test('one call of the script runs at a time, and the script with it', () => {
  const items = [...begun(), call('a'), call('b'), paused(), may('a', 'allow'), may('b', 'allow')]
  expect(see(items).states).toEqual({ s: 'running', a: 'running', b: 'next' })
  expect(see(items).view.working).toBe(true)
  expect(see([...items, back('a')]).states).toEqual({ s: 'running', a: 'done', b: 'running' })
  expect(see([...items, back('a'), back('b'), back('s')]).states).toEqual({
    s: 'done',
    a: 'done',
    b: 'done',
  })
})

test('a call of the script that needs the person asks them, and nothing says it works', () => {
  const { view, states } = see([...begun(), call('a'), paused(), may('a', 'pending')])
  expect(view.entries.at(-1)).toMatchObject({ type: 'approval', callId: 'a', tool: 'mail__send' })
  expect(states).toEqual({ s: 'elsewhere' })
  expect(view.working).toBe(false)
  expect(view.waiting).toBe(true)
})

const given = (mode: string) => [
  ...begun(mode),
  call('a', GIVE_TASK),
  may('a', 'allow'),
  item({ kind: 'tool_running', callId: 'a' }),
]

test('a task given from a script holds the Wicamarade only when the script does', () => {
  expect(awaitedIn(given('awaited')).map(({ holds }) => holds)).toEqual([true])
  expect(awaitedIn(given('background')).map(({ holds }) => holds)).toEqual([false])
})

test('the whole conversation says which script made a call', () => {
  const whole = wholeConversation({
    title: 'T',
    replier: 'Vie',
    items: [...begun(), call('a'), paused(), may('a', 'allow'), back('a'), back('s')],
  })
  expect(whole).toContain('mail__send')
  expect(whole).toContain('made by the script s')
})
