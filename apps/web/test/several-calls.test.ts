// Several calls asked for at once, requests and stops: the line of the work, its steps, the crab,
// the sidebar and the hall say the same true thing, from journals in the order the harness writes
// them. It asks for every permission of a response first, then runs the calls one after another.

import { describe, expect, test } from 'bun:test'
import { type Item, replyChannel } from '@workers-intelligence-commons/wica-client'
import { didWords, stepNote, stepTitle } from '../src/conversation/step-words.ts'
import { timesOf, turnsOf, wentWrong, workLine } from '../src/conversation/turns.ts'
import { conversationView } from '../src/conversation/view.ts'
import { roomStateOf } from '../src/rooms/watch.tsx'
// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { rowLine } = await import('../src/shell/RoomList.tsx')

let n = 0
const at = '2026-12-05T10:00:00.000Z'
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const asked = (text = 'Go') => item({ kind: 'message', parts: [{ type: 'text', text }] })
const call = (callId: string, tool: string, input: unknown = {}, mode = 'awaited') =>
  item({ kind: 'tool_call', callId, tool, input, mode })
const may = (callId: string, answer: 'allow' | 'deny' | 'pending', decidedBy = 'wica') =>
  item({ kind: 'permission', callId, answer, decidedBy })
const back = (callId: string, text: string, more: object = {}) =>
  item({ kind: 'tool_result', callId, output: [{ type: 'text', text }], ...more })
const search = (id: string, query: string) => call(id, 'notion__search', { query })

function see(items: readonly Item[], live: ReadonlyMap<string, string> = new Map()) {
  const view = conversationView(items, live)
  const turns = turnsOf(view)
  const turn = turns.at(-1)!
  const room = roomStateOf(view, false, null)
  return {
    view,
    turn,
    line: workLine(turn, view, timesOf(items, turns)),
    steps: turn.steps.flatMap((s) =>
      s.type === 'tool' ? [[stepTitle(s), stepNote(s)].filter(Boolean).join(' · ')] : [],
    ),
    crab: room.crab,
    row: rowLine(room, room.presence, false),
  }
}

const counted = (tool: string, times: number) =>
  didWords(
    Array.from({ length: times }, () => tool),
    0,
  )

const both = () => [
  asked(),
  search('a', 'receipts'),
  call('b', 'mail__send_email', { subject: 'Invoice' }),
  may('a', 'allow'),
  may('b', 'allow'),
]

describe('several calls asked for at once', () => {
  test('only the one that runs is said to run, and the others wait their turn', () => {
    const { line, steps, crab, row, view } = see(both())
    expect(line.title).toBe('Using Notion')
    expect(row).toBe('Using Notion…')
    expect(steps).toEqual([
      'Searching Notion for “receipts”',
      'Sending “Invoice” in Mail · waits its turn',
    ])
    expect(crab).toBe('reading')
    expect(view.working).toBe(true)
  })

  test('the next one runs once the first has its answer', () => {
    const { line, steps, crab } = see([...both(), back('a', 'found')])
    expect(line.title).toBe('Using Mail')
    expect(steps[1]).toBe('Sending “Invoice” in Mail')
    expect(crab).toBe('working')
  })

  test('a call left without an answer by an earlier message is not what it does now', () => {
    const { line, crab } = see([...both(), asked('Something else')])
    expect(line.title).toBe('Thinking')
    expect(crab).toBe('thinking')
  })

  test('one that waits for the person comes first, while the line still says what runs', () => {
    const items = [
      asked(),
      search('a', 'receipts'),
      call('b', 'mail__send_email', { subject: 'Invoice' }),
      may('a', 'allow'),
      may('b', 'pending'),
    ]
    const { line, crab, row, view, turn } = see(items)
    expect(line.title).toBe('Waits for you')
    expect(line.summary).toBe('Using Notion meanwhile')
    expect([crab, row]).toEqual(['waiting', 'Waits for you'])
    // It runs, so it can be stopped.
    expect([view.working, turn.running]).toEqual([true, true])
    const after = see([...items, back('a', 'found')])
    expect([after.view.working, after.line.title, after.line.summary]).toEqual([
      false,
      'Waits for you',
      '1 search',
    ])
  })

  test('a call sent to another Wicamarade keeps nothing running, once the others are done', () => {
    const items = [
      asked(),
      call('t', 'create_child', { name: 'Ledger' }),
      search('a', 'receipts'),
      may('t', 'allow'),
      may('a', 'allow'),
      item({ kind: 'tool_running', callId: 't' }),
    ]
    expect(see(items).line.title).toBe('Using Notion')
    const { line, view, steps, crab } = see([...items, back('a', 'found')])
    expect([view.working, line.title, crab]).toEqual([false, 'Waits for Ledger', 'rest'])
    expect(steps[0]).toBe('Gave a task to Ledger · no answer yet')
  })

  test('a call that goes on in the background is not said to be done', () => {
    const items = [
      asked(),
      call('b', 'mail__send_email', { subject: 'Invoice' }, 'background'),
      may('b', 'allow'),
      item({ kind: 'tool_running', callId: 'b' }),
      back('b', 'Started.', { receipt: true }),
    ]
    expect(see(items).steps).toEqual(['Sending “Invoice” in Mail · goes on in the background'])
    const outcome = item({
      kind: 'tool_outcome',
      callId: 'b',
      output: [{ type: 'text', text: 'ok' }],
    })
    expect(see([...items, outcome]).steps).toEqual(['Sent “Invoice” in Mail · ok'])
  })
})

describe('a stop by the person', () => {
  test('during a tool is said as a stop, never as a failure', () => {
    const { turn, line, steps } = see([
      asked(),
      search('a', 'receipts'),
      may('a', 'allow'),
      back('a', 'Interrupted.', { isError: true }),
      item({ kind: 'interrupted' }),
    ])
    expect(line.alert).toBeUndefined()
    expect(turn.steps.some(wentWrong)).toBe(false)
    expect(steps).toEqual(['Searching Notion for “receipts” · stopped by you'])
    expect(line.summary).toBeUndefined()
  })

  test('leaves a failure that came before it a failure', () => {
    const { line } = see([
      asked(),
      search('a', 'receipts'),
      may('a', 'allow'),
      back('a', 'No network', { isError: true }),
      item({ kind: 'interrupted' }),
    ])
    expect(line.alert).toBe('1 step failed')
  })
})

describe('the count of a closed line', () => {
  test('leaves out what did not happen, and says what was refused', () => {
    const { line, steps } = see([
      asked(),
      call('b', 'mail__send_email', { subject: 'Invoice' }),
      may('b', 'deny', 'person'),
      back('b', 'Refused.', { isError: true }),
      call('c', 'mail__send_email', { subject: 'Again' }),
      may('c', 'allow'),
      back('c', 'No network', { isError: true }),
      item({ kind: 'text', text: 'It did not work.' }),
    ])
    expect(line.summary).toBe('1 step refused')
    expect(line.alert).toBe('1 step failed')
    expect(steps[0]).toBe('Sending “Invoice” in Mail · you refused it')
  })

  test('reads as correct English, whatever the tool and the number', () => {
    expect([1, 2].map((k) => counted('notion__get_page', k))).toEqual([
      '1 page read',
      '2 pages read',
    ])
    expect([1, 2].map((k) => counted('mail__send_email', k))).toEqual([
      '1 email sent',
      '2 emails sent',
    ])
    expect(counted('calendar__create_event', 2)).toBe('2 events created')
    expect(counted('crm__get_people', 2)).toBe('used Crm 2 times')
    expect(counted('crm__get_person', 2)).toBe('2 people read')
    expect(counted('notion__create_database_entry', 2)).toBe('2 entries written')
    for (const [tool, words] of [
      ['notion__get_me', 'used Notion 2 times'],
      ['bank__send_money', 'used Bank 2 times'],
      ['get_weather', 'used “get weather” 2 times'],
      ['files__read_from_url', 'used Files 2 times'],
      ['notion__list_pages', 'used Notion 2 times'],
      ['shop__get_status', 'used Shop 2 times'],
      ['get_news', 'used “get news” 2 times'],
      ['read_data', 'used “read data” 2 times'],
    ] as const)
      expect([tool, counted(tool, 2)]).toEqual([tool, words])
  })
})

test('a thought and a reply still written are drawn once', () => {
  const start = asked()
  const { view } = see([start], new Map([[replyChannel(start.id), 'Hello']]))
  expect(view.entries.map((e) => e.type)).toEqual(['person', 'assistant'])
})
