// The turns of a conversation, from journals shaped as Wica stores them: the steps in the order
// they happened, what is the answer, what never folds, the durations Wica measured, the words of a
// step, and the state of the crab.

import { describe, expect, test } from 'bun:test'
import {
  type Item,
  reasoningChannel,
  replyChannel,
} from '@workers-intelligence-commons/wica-client'
import { didWords, durationWords, stepNote, stepTitle } from '../src/conversation/step-words.ts'
import { opensByItself, timesOf, turnsOf, workLine } from '../src/conversation/turns.ts'
import { conversationView } from '../src/conversation/view.ts'
import { crabStateOf } from '../src/rooms/crab-state.ts'

let n = 0
const at = '2026-12-05T10:00:00.000Z'
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const message = (text: string) => item({ kind: 'message', parts: [{ type: 'text', text }] })
const measured = (durationMs: number, reasoningMs?: number) => ({
  call: { model: 'demo', durationMs, ...(reasoningMs === undefined ? {} : { reasoningMs }) },
})
const thought = (text: string, meta?: object) => item({ kind: 'reasoning', text, meta })
const said = (text: string, meta?: object) => item({ kind: 'text', text, meta })
const call = (callId: string, tool: string, input: unknown = {}, meta?: object) =>
  item({ kind: 'tool_call', callId, tool, input, mode: 'awaited', meta })
const result = (callId: string, text: string, more: object = {}) =>
  item({ kind: 'tool_result', callId, output: [{ type: 'text', text }], ...more })
const none = new Map<string, string>()

/** The turns of a journal, with what their lines say. */
function read(items: readonly Item[], live: ReadonlyMap<string, string> = none) {
  const view = conversationView(items, live)
  const turns = turnsOf(view)
  const times = timesOf(items, turns)
  return { view, turns, times, lines: turns.map((turn) => workLine(turn, view, times)) }
}

const receipts = () => [
  message('Put my receipts in order'),
  thought('Notion first.', measured(8000, 5000)),
  said('I will look in Notion.'),
  call('c1', 'notion__search', { query: 'receipts' }),
  result('c1', '[{"a":1},{"a":2}]', { meta: { run: { durationMs: 2000 } } }),
  call('c2', 'mail__search_messages', { query: 'March' }, measured(1000)),
  result('c2', 'The mail did not answer.', { isError: true, meta: { run: { durationMs: 500 } } }),
  said('I found 2.', measured(1500)),
]

describe('a turn', () => {
  test('holds every step in the order it happened, and ends on the answer', () => {
    const { turns } = read(receipts())
    expect(turns).toHaveLength(1)
    expect(turns[0]!.steps.map((s) => s.type)).toEqual(['reasoning', 'assistant', 'tool', 'tool'])
    expect(turns[0]!.answer.map((a) => a.text)).toEqual(['I found 2.'])
  })

  test('says closed how long it worked, what it did and what failed', () => {
    const { lines, turns, view, times } = read(receipts())
    expect(lines).toEqual([
      { title: 'Worked for 13 s', summary: '2 searches', alert: '1 step failed' },
    ])
    expect(opensByItself(turns[0]!, view)).toBe(false)
    expect([...times.steps.values()]).toEqual([5000])
  })

  test('with neither a tool nor a thought is only the message and the answer', () => {
    const { turns } = read([message('Hi'), said('Hello')])
    expect(turns[0]).toMatchObject({ steps: [], answer: [{ text: 'Hello' }] })
  })

  test('starts at each message, and only the last one goes on', () => {
    const { turns } = read([...receipts(), message('Thanks'), thought('Polite.')])
    expect(turns.map((t) => [t.newest, t.running])).toEqual([
      [false, false],
      [true, true],
    ])
  })

  test('has no duration when one of its parts was not measured', () => {
    const items = receipts().map((i) => (i.kind === 'tool_result' ? { ...i, meta: {} } : i))
    expect(read(items as Item[]).lines[0]!.title).toBe('Worked')
    const refused = [message('Hi'), thought('Hm.'), said('Hello')]
    expect(read(refused).lines[0]!.title).toBe('Thought first')
  })

  test('keeps a failure it ended on outside the fold', () => {
    const items = [...receipts().slice(0, 5), item({ kind: 'model_failed', error: 'Down' })]
    const { turns } = read(items)
    expect(turns[0]!.ends.map((e) => e.type)).toEqual(['failure'])
    expect(turns[0]!.steps.map((s) => s.type)).not.toContain('failure')
  })
})

describe('a request that waits for the person', () => {
  const question = { kind: 'confirm', question: 'Now?' }

  test('is never a step, and keeps the work open with what led to it', () => {
    const items = [message('Plan it'), said('One thing first.'), call('q', 'ask_user', question)]
    const { turns, view, lines } = read(items)
    expect(turns[0]!.requests.map((r) => r.type)).toEqual(['question'])
    expect(turns[0]!.steps.map((s) => s.type)).toEqual(['assistant'])
    expect(opensByItself(turns[0]!, view)).toBe(true)
    expect(lines[0]!.title).toBe('Waits for you')
  })

  test('becomes one step with the answer once answered', () => {
    const items = [
      message('Plan it'),
      call('q', 'ask_user', question),
      result('q', 'yes'),
      said('Planned.'),
    ]
    const { turns, lines } = read(items)
    expect(turns[0]!.steps.map((s) => s.type)).toEqual(['answered'])
    expect(lines[0]!.summary).toBe('1 question answered')
  })

  test('refused is said as a refusal, not as a failure', () => {
    const items = [
      message('Write it'),
      call('c', 'write_note'),
      item({ kind: 'permission', callId: 'c', answer: 'deny', decidedBy: 'person' }),
      said('As you like.'),
    ]
    const { turns, lines } = read(items)
    expect(lines[0]!.alert).toBeUndefined()
    const [step] = turns[0]!.steps
    expect(step?.type === 'tool' && stepNote(step)).toBe('you refused it')
  })
})

const title = (tool: string, input: unknown = {}, state: 'done' | 'running' = 'done') =>
  stepTitle({ tool, input, state })

describe('the words of a step', () => {
  test('say in daily words what it did, or does now', () => {
    expect(title('notion__search', { query: 'receipts' })).toBe('Searched Notion for “receipts”')
    expect(title('notion__search', { query: 'receipts' }, 'running')).toBe(
      'Searching Notion for “receipts”',
    )
    expect(title('notion__create_page', { title: 'Receipts' })).toBe('Wrote “Receipts” in Notion')
  })

  test('stay honest about a tool Wica does not know', () => {
    expect(title('frobnicate_widget', { query: 'x' })).toBe('Used “frobnicate widget”')
    expect(didWords(['frobnicate_widget'], 0)).toBe('used “frobnicate widget”')
  })

  test('count a long work by kinds, and the rest together', () => {
    expect(
      didWords(
        ['a__search', 'b__find', 'a__create_page', 'a__delete_page', 'a__send_mail', 'zip'],
        0,
      ),
    ).toBe('2 searches, 1 page written, 1 page removed, 2 other steps')
  })

  test('say a duration as a person does', () => {
    expect([400, 8000, 59_600, 3_900_000].map(durationWords)).toEqual([
      'under a second',
      '8 s',
      '1 min',
      '1 h 5 min',
    ])
  })
})

const state = (items: readonly Item[], live = none, stopped = false) =>
  crabStateOf(conversationView(items, live), stopped)

describe('the state of the crab', () => {
  const asked = message('Go')

  test('says what the Wicamarade does now', () => {
    expect(state([asked])).toBe('thinking')
    expect(state([asked], new Map([[reasoningChannel(asked.id), 'Hm']]))).toBe('thinking')
    expect(state([asked], new Map([[replyChannel(asked.id), 'He']]))).toBe('working')
    expect(state([asked, call('c', 'notion__search')])).toBe('reading')
    expect(state([asked, call('c', 'notion__create_page')])).toBe('working')
    expect(state([asked, call('c', 'notion__search'), result('c', 'found')])).toBe('thinking')
  })

  test('says that it waits, failed, finished or was stopped', () => {
    expect(state([asked, call('q', 'ask_user', { kind: 'confirm', question: '?' })])).toBe(
      'waiting',
    )
    expect(state([asked, item({ kind: 'model_failed', error: 'Down' })])).toBe('failed')
    expect(state([asked, said('Done.')])).toBe('done')
    expect(state([asked, said('Done.')], none, true)).toBe('asleep')
    expect(state([])).toBe('rest')
  })
})
