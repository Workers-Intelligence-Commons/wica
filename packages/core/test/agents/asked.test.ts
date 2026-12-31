// Who a turn is asked by, read from the journal alone (ADR 0082), where several people write in turn,
// write while a turn goes on, or a call waits while others do.

import { expect, test } from 'bun:test'
import type { Input, Item } from '@workers-intelligence-commons/harness'
import {
  allOf,
  asAsked,
  askedForCall,
  askedForPage,
  askedNext,
  askersOf,
  begunForCall,
  isForCard,
  isUnderWay,
  stampReadFrom,
  writersIn,
} from '../../src/agents/asked.ts'
import type { Conversation, WakeSource } from '../../src/agents/port.ts'
import { UNKNOWN_ASKER } from '../../src/authz/port.ts'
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
  [...allOf(askedNext(items, 'ada', input, who === undefined ? undefined : from(who)))].toSorted()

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

test('what others say while a call waits changes nothing of who asked for it', () => {
  const items = [wrote('ada'), called('c1'), wrote('bob')]
  // Bob's words are still unanswered, so what the agent does next is for him too, the call aside.
  expect(next(items, allowed('c1'))).toEqual(['bob'])
  const agent = { id: 'a', owner: 'ada', askedBy: ['bob'] } as unknown as Conversation
  expect(asAsked(agent, items, 'c1').askedBy).toEqual([])
})

const cuts: readonly (readonly [string, Record<string, unknown>])[] = [
  ['interrupted before a word', { kind: 'interrupted' }],
  ['failed', { kind: 'model_failed' }],
  // The harness marks the last thing that had come, and writes nothing after it.
  ['stopped while it was written', { kind: 'text', text: 'Her sal', stopped: true }],
  ['stopped while it was thought', { kind: 'reasoning', text: 'Bob wants', stopped: true }],
]
test.each(cuts)(
  'a request left without an answer, %s, stays with the next turn until it is answered',
  (_, cut) => {
    const items = [wrote('bob'), item(cut)]
    expect(next(items, message, 'ada')).toEqual(['bob'])
    expect(next(items, { type: 'resume', at })).toEqual(['bob'])
    const again = [...items, wrote('ada'), called('c1'), got('c1')]
    expect(next(again, { type: 'resume', at })).toEqual(['bob'])
    expect(askedForCall(again, 'ada', 'c1')).toEqual(['bob'])
    expect(next([...again, item(cut), wrote('ada')], message, 'ada')).toEqual(['bob'])
    expect(next([...again, said()], message, 'ada')).toEqual([])
    // A text cut short by the interruption answered nothing.
    expect(next([wrote('bob'), said(), item(cut)], message, 'ada')).toEqual(['bob'])
  },
)

test('nobody is taken for who asked for what the journal does not hold', () => {
  const items = [wrote('bob'), said()]
  const agent = { id: 'a', owner: 'ada' } as unknown as Conversation
  expect(askedForCall(items, 'ada', 'gone')).toBeNull()
  expect(askedForPage(items, 'ada', 'gone')).toBeNull()
  expect(asAsked(agent, items, 'gone').askedBy).toEqual([UNKNOWN_ASKER])
})

test('a page holds the words of whoever had it shown and of whoever had it changed', () => {
  const update = item({
    kind: 'tool_result',
    callId: 'c2',
    output: parts,
    display: { type: 'wica_page_data', page: 'c1', data: {} },
  })
  const items = [wrote('ada'), called('c1'), got('c1'), said(), wrote('bob'), called('c2'), update]
  expect(askedForPage(items, 'ada', 'c1')).toMatchObject({ by: ['bob'], left: [] })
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

/** What Bob wrote where others are called, given to the agent to read. */
const told = (source: object = {}) =>
  item({
    kind: 'context',
    role: 'user',
    trust: 'known',
    defer: true,
    parts,
    meta: { [WAKE_META]: { kind: 'wica', askedBy: ['bob'], ...source } },
  })

test('whoever wrote what the agent only reads joins the turn that reads it, until it is answered', () => {
  expect(next([told()], message, 'ada')).toEqual(['bob'])
  expect(next([wrote('ada'), called('c1'), got('c1'), told()], { type: 'resume', at })).toEqual([
    'bob',
  ])
  const items = [told(), wrote('ada'), called('c1')]
  expect(askedForCall(items, 'ada', 'c1')).toEqual(['bob'])
  expect(next([...items, got('c1'), said()], message, 'ada')).toEqual([])
  // A call made before those words is not theirs to answer for.
  expect(askedForCall([wrote('ada'), called('c1'), told()], 'ada', 'c1')).toEqual([])
})

test('the answers a card is written from count for every later turn, and its turn alone is of the card', () => {
  const card = item({
    kind: 'message',
    parts,
    meta: { [WAKE_META]: { kind: 'person', said: 'card-asked:w:1' } },
  })
  const asked = [wrote('ada'), called('c0'), told({ lasting: true }), card, called('c1')]
  const failed = [...asked, got('c1'), item({ kind: 'model_failed' }), wrote('ada'), called('c2')]
  const after = [...failed, got('c2'), said(), wrote('ada'), called('c3')]
  expect(['c0', 'c1', 'c2', 'c3'].map((id) => isForCard(after, 'ada', id))).toEqual([
    false,
    true,
    true,
    false,
  ])
  expect(askedForCall(after, 'ada', 'c3')).toEqual(['bob'])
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

/** The result of a call that gave words of these people. */
const gave = (callId: string, ...people: string[]) =>
  stampReadFrom([got(callId)], new Map([[callId, people]]))[0] as Item

test('who wrote what a tool gave limits the turn until it is answered, and asks for nothing', () => {
  const items = [wrote('ada'), called('c1'), gave('c1', 'bob', 'ada')]
  expect(askedNext(items, 'ada', message, undefined)).toMatchObject({ by: [], left: ['bob'] })
  const later = [...items, called('c2')]
  expect(askedForCall(later, 'ada', 'c2')).toEqual(['bob'])
  expect(begunForCall(later, 'ada', 'c2')).toEqual([])
  expect(next([...items, said()], message, 'ada')).toEqual([])
})

test('a turn cut short leaves the words it read for the next one', () => {
  const items = [
    wrote('ada'),
    called('c1'),
    gave('c1', 'bob'),
    item({ kind: 'model_failed', error: 'x' }),
  ]
  expect(next([...items, wrote('ada')], message, 'ada')).toEqual(['bob'])
})

test('an item says whose words it holds', () => {
  const items = [wrote('bob'), said(), wrote('ada'), called('c1'), gave('c1', 'dora'), said()]
  const words = writersIn(items, 'ada')
  expect(items.map(({ id }) => [...(words.get(id) ?? [])].toSorted())).toEqual([
    ['bob'],
    ['ada', 'bob'],
    ['ada'],
    ['ada'],
    ['ada', 'dora'],
    ['ada', 'dora'],
  ])
})
