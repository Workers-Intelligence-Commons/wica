// The rules of a turn that nothing else holds, each stated by what a person reads: the time a turn
// worked leaves out every wait that was not the Wicamarade's, what is refused is said as refused,
// what opens by itself and what the search reaches, and what the crab does when several things
// are true at once. Each one was found by breaking it and seeing every other test pass.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { stepNote } from '../src/conversation/step-words.ts'
import {
  hasWork,
  hiddenWords,
  opensByItself,
  timesOf,
  turnsOf,
  workLine,
} from '../src/conversation/turns.ts'
import { conversationView } from '../src/conversation/view.ts'
import { crabStateOf } from '../src/rooms/crab-state.ts'

let n = 0
const at = '2026-12-05T10:00:00.000Z'
const item = (body: Record<string, unknown>): Item => ({ id: `r${++n}`, at, ...body }) as Item
const asked = () => item({ kind: 'message', parts: [{ type: 'text', text: 'Go' }] })
const said = (text: string, meta?: object) => item({ kind: 'text', text, meta })
const call = (callId: string, tool: string, input: unknown = {}, meta?: object, mode = 'awaited') =>
  item({ kind: 'tool_call', callId, tool, input, mode, meta })
const may = (callId: string, answer: 'allow' | 'deny' | 'pending', decidedBy = 'wica') =>
  item({ kind: 'permission', callId, answer, decidedBy })
const back = (callId: string, text: string, more: object = {}) =>
  item({ kind: 'tool_result', callId, output: [{ type: 'text', text }], ...more })
const modelMs = (durationMs: number) => ({ call: { model: 'demo', durationMs } })
const runMs = (durationMs: number) => ({ meta: { run: { durationMs } } })
const none = new Map<string, string>()

function read(items: readonly Item[]) {
  const view = conversationView(items, none)
  const turns = turnsOf(view)
  const times = timesOf(items, turns)
  return { view, turns, turn: turns.at(-1)!, title: workLine(turns.at(-1)!, view, times).title }
}

describe('the time a turn worked', () => {
  // Each journal holds 2 s of the Wicamarade's own work, and a wait that is not its work.
  test('leaves out the time the person took to answer', () => {
    const question = { kind: 'confirm', question: 'Now?' }
    const items = [
      asked(),
      call('q', 'ask_user', question, modelMs(1000)),
      back('q', 'yes', runMs(600_000)),
      said('Planned.', modelMs(1000)),
    ]
    expect(read(items).title).toBe('Worked for 2 s')
  })

  test('leaves out the time another Wicamarade took', () => {
    const items = [
      asked(),
      call('t', 'create_child', { name: 'Ledger' }, modelMs(1000)),
      may('t', 'allow'),
      item({ kind: 'tool_running', callId: 't' }),
      back('t', 'Counted.', runMs(90_000)),
      said('Done.', modelMs(1000)),
    ]
    expect(read(items).title).toBe('Worked for 2 s')
  })

  test('leaves out the time before a refusal', () => {
    const items = [
      asked(),
      call('c', 'mail__send_email', {}, modelMs(1000)),
      may('c', 'deny', 'person'),
      back('c', 'Refused.', { isError: true, ...runMs(30_000) }),
      said('Understood.', modelMs(1000)),
    ]
    expect(read(items).title).toBe('Worked for 2 s')
  })

  test('is not said when the turn ended on a stop or a failure', () => {
    const worked = [asked(), call('c', 'notion__search', {}, modelMs(1000)), may('c', 'allow')]
    const done = back('c', 'found', runMs(500))
    // A failure leaves it at "Worked"; a stop says who stopped it instead (ADR 0060), and neither
    // says a time.
    expect(read([...worked, done, item({ kind: 'model_failed', error: 'Down' })]).title).toBe(
      'Worked',
    )
    expect(read([...worked, done, item({ kind: 'interrupted' })]).title).toBe('Stopped by you')
  })
})

const gave = () => [
  asked(),
  call('t', 'create_child', { name: 'Ledger' }),
  may('t', 'allow'),
  item({ kind: 'tool_running', callId: 't' }),
]

describe('what a turn opens by itself', () => {
  test('is its work while the others it waits for have not answered, and no longer', () => {
    const waiting = read(gave())
    expect(waiting.view.awaited).toHaveLength(1)
    expect(opensByItself(waiting.turn, waiting.view)).toBe(true)
    const answered = read([...gave(), back('t', 'Counted.'), said('All counted.')])
    expect(opensByItself(answered.turn, answered.view)).toBe(false)
  })
})

describe('a turn of notes only', () => {
  test('has no work when it holds nothing but the note of a shortened conversation', () => {
    const { turn } = read([asked(), item({ kind: 'compacted' })])
    expect(turn.steps.map((s) => s.type)).toEqual(['compacted'])
    expect(hasWork(turn)).toBe(false)
  })

  test('has work as soon as it holds a tool', () => {
    const { turn } = read([
      asked(),
      call('c', 'notion__search'),
      may('c', 'allow'),
      back('c', 'ok'),
    ])
    expect(hasWork(turn)).toBe(true)
  })
})

describe('the words of a step that only show once it is open', () => {
  test('hold what the tool was given and what it gave back, for the search of the room', () => {
    const items = [
      asked(),
      call('c', 'notion__search', { query: 'greenhouse' }),
      may('c', 'allow'),
      back('c', 'Receipts named last week'),
    ]
    const [step] = read(items).turn.steps
    expect(step?.type).toBe('tool')
    expect(hiddenWords(step!)).toContain('greenhouse')
    expect(hiddenWords(step!)).toContain('Receipts named last week')
  })
})

const refused = (decidedBy: string) => {
  const items = [
    asked(),
    call('c', 'mail__send_email', {}),
    may('c', 'deny', decidedBy),
    back('c', 'Refused.', { isError: true }),
  ]
  const [step] = read(items).turn.steps
  return step?.type === 'tool' ? stepNote(step) : undefined
}

describe('a call that was refused', () => {
  test('says by whom: the person, or the rules of its approvals', () => {
    expect(refused('person')).toBe('you refused it')
    expect(refused('wica')).toBe('the rules refuse it')
  })
})

describe('the crab', () => {
  test('rests, not done, while the Wicamarade waits for others it gave a task to', () => {
    const items = [
      asked(),
      call('t', 'create_child', { name: 'Ledger' }, undefined, 'background'),
      may('t', 'allow'),
      item({ kind: 'tool_running', callId: 't' }),
      back('t', 'Started.', { receipt: true }),
      said('I gave it to Ledger.'),
    ]
    const waiting = conversationView(items, none)
    expect([waiting.awaited.length, waiting.working]).toEqual([1, false])
    expect(crabStateOf(waiting, false)).toBe('rest')
    const answered = conversationView(
      [
        ...items,
        item({ kind: 'tool_outcome', callId: 't', output: [{ type: 'text', text: 'ok' }] }),
        said('Ledger finished.'),
      ],
      none,
    )
    expect(crabStateOf(answered, false)).toBe('done')
  })

  test('keeps a request first, then a failure, then a stop by the person', () => {
    const asking = conversationView(
      [asked(), call('q', 'ask_user', { kind: 'confirm', question: 'Now?' })],
      none,
    )
    expect([crabStateOf(asking, true), crabStateOf(asking, false)]).toEqual(['waiting', 'waiting'])
    const failed = conversationView([asked(), item({ kind: 'model_failed', error: 'Down' })], none)
    expect([crabStateOf(failed, true), crabStateOf(failed, false)]).toEqual(['failed', 'failed'])
    const quiet = conversationView([asked(), said('Hello.')], none)
    expect([crabStateOf(quiet, true), crabStateOf(quiet, false)]).toEqual(['asleep', 'done'])
  })
})
