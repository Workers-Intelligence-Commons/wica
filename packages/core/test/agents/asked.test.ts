// Who a turn is asked by, read from the journal alone (ADR 0082), where several people write in turn,
// write while a turn goes on, or a call waits while others do.

import { expect, test } from 'bun:test'
import type { Input, Item } from '@workers-intelligence-commons/harness'
import { askedForCall, askedNext, askersOf, isUnderWay } from '../../src/agents/asked.ts'
import type { WakeSource } from '../../src/agents/port.ts'
import { WAKE_META } from '../../src/agents/wakes.ts'

let n = 0
const item = (it: Record<string, unknown>) =>
  ({ id: `i${++n}`, at: '2026-12-28T10:00:00.000Z', ...it }) as unknown as Item
const from = (who: string): WakeSource =>
  who === 'ada' ? { kind: 'person' } : { kind: 'person', someone: { personId: who, name: who } }
const parts = [{ type: 'text', text: 'Hello' }] as const
const wrote = (who: string) =>
  item({
    kind: who === 'ada' ? 'message' : 'agent_message',
    agent: who,
    trust: 'known',
    parts,
    meta: { [WAKE_META]: from(who) },
  })
const said = () => item({ kind: 'text', text: 'Noted.' })
const called = (callId: string) => item({ kind: 'tool_call', callId, tool: 't', input: {} })
const got = (callId: string) => item({ kind: 'tool_result', callId, output: parts })

const at = '2026-12-28T10:01:00.000Z'
const message: Input = { type: 'message', parts: [...parts], at }
const allowed = (callId: string) =>
  ({ type: 'permission', callId, decision: { answer: 'allow' }, at }) as unknown as Input
const next = (items: Item[], input: Input, who?: string) =>
  [...askedNext(items, 'ada', input, who === undefined ? undefined : from(who))].toSorted()

test('each turn is asked by whoever wrote what began it', () => {
  const items = [wrote('bob'), said()]
  expect(next(items, message, 'ada')).toEqual([])
  expect(next([...items, wrote('ada'), said()], message, 'dora')).toEqual(['dora'])
})

test('whoever writes while a turn goes on joins those who asked for it', () => {
  const items = [wrote('bob'), called('c1'), got('c1')]
  expect(isUnderWay(items, 'ada')).toBe(true)
  expect(next(items, message, 'ada')).toEqual(['bob'])
  expect(next(items, message, 'dora')).toEqual(['bob', 'dora'])
})

test('a call that waited stays asked by whoever had it made, whatever was said since', () => {
  const items = [wrote('bob'), called('c1'), wrote('ada'), called('c2'), wrote('dora'), said()]
  expect(next(items, allowed('c1'))).toEqual(['bob'])
  expect(next(items, allowed('c2'))).toEqual([])
  expect(askedForCall(items, 'ada', 'c1')).toEqual(['bob'])
  // What follows it follows its asker's words, not the last message's.
  expect(next([...items, got('c1')], { type: 'resume', at })).toEqual(['bob'])
})

test('someone who answers a question of the agent joins those who asked', () => {
  const answered = item({
    kind: 'tool_answer',
    callId: 'c1',
    answer: 'yes',
    meta: { [WAKE_META]: from('bob') },
  })
  const items = [wrote('ada'), called('c1'), answered, got('c1')]
  expect(next(items, { type: 'resume', at })).toEqual(['bob'])
})

/** Who a turn is asked by, for each thing that can wake an agent: a new one does not compile. */
const WOKEN: { readonly [K in WakeSource['kind']]: readonly [WakeSource & { kind: K }, string[]] } =
  {
    person: [{ kind: 'person', someone: { personId: 'dora', name: 'dora' } }, ['dora']],
    agent: [{ kind: 'agent', agentId: 'other', askedBy: ['dora'] }, ['dora']],
    timer: [
      { kind: 'timer', timerId: 't', setBy: 'agent', due: '', missed: 0, askedBy: ['dora'] },
      ['dora'],
    ],
    check: [{ kind: 'check', checkId: 'c', answer: 'yes', askedBy: ['dora'] }, ['dora']],
    page: [{ kind: 'page', callId: 'c', askedBy: ['dora'] }, ['dora']],
    // These carry on a call, whose turn says who asked, as the tests of the journal hold.
    background: [{ kind: 'background', callId: 'c' }, []],
    deadline: [{ kind: 'deadline' }, []],
    // Nobody's words but the owner's, or a sender Wica does not know and never trusts.
    program: [{ kind: 'program', name: 'Backup' }, []],
    webhook: [{ kind: 'webhook' }, []],
    mcp: [{ kind: 'mcp', server: 'mail' }, []],
    birth: [{ kind: 'birth' }, []],
    limit: [{ kind: 'limit', limit: 1, until: '' }, []],
    wica: [{ kind: 'wica' }, []],
  }

test('whatever wakes an agent says who asked for it', () => {
  for (const [source, people] of Object.values(WOKEN))
    expect(askersOf(source, 'ada')).toEqual(people)
})
