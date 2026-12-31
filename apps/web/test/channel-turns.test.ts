// What a channel draws of its Wicamarades' work (ADR 0057, 0060): the turn of each seat, in the
// place where it happened, with its steps, its live line, its request or its stop, and the reply the
// channel holds as the turn's answer, never twice.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { STOPPED_BY_META } from '@workers-intelligence-commons/wica-client/api'
import { type SeatFeed, seatedTurns } from '../src/conversation/channel-turns.ts'
import { conversationView } from '../src/conversation/view.ts'

const none = new Map<string, string>()
const CHANNEL = 'kitchen'

/** An item, `s` seconds after the start of the afternoon. */
const at = (s: number) => new Date(Date.UTC(2026, 11, 22, 14, 0, s)).toISOString()
const item = (id: string, s: number, body: Record<string, unknown>): Item =>
  ({ id, at: at(s), ...body }) as Item

/** What the person wrote in the channel. */
const person = (id: string, s: number, text: string) =>
  item(id, s, { kind: 'message', parts: [{ type: 'text', text }], meta: { channel: true } })
/** What a Wicamarade says to everyone, as its reply is posted in the channel. */
const posted = (seat: string, reply: string, s: number, text: string) =>
  item(`said:${seat}:${reply}`, s, {
    kind: 'agent_message',
    agent: seat.split(':').at(-1),
    trust: 'known',
    parts: [{ type: 'text', text }],
    meta: { channel: true },
  })

/** The message of the channel that woke a seat, as the seat's journal holds it. */
const woken = (id: string, s: number, said: string, text: string) =>
  item(id, s, {
    kind: 'message',
    parts: [{ type: 'text', text }],
    meta: { wake: { kind: 'person', said } },
  })
const told = (id: string, s: number, said: string, text: string) =>
  item(id, s, {
    kind: 'context',
    role: 'user',
    defer: true,
    parts: [{ type: 'text', text }],
    meta: { wake: { kind: 'wica', said } },
  })

const search = (callId: string, s: number) => [
  item(`call-${callId}`, s, {
    kind: 'tool_call',
    callId,
    tool: 'search_notes',
    input: { q: 'boxes' },
  }),
  item(`perm-${callId}`, s + 1, { kind: 'permission', callId, answer: 'allow' }),
]
const found = (callId: string, s: number) =>
  item(`result-${callId}`, s, {
    kind: 'tool_result',
    callId,
    output: [{ type: 'text', text: 'Thirty boxes.' }],
  })

const feed = (agent: string, name: string, items: readonly Item[]): SeatFeed => ({
  seat: `${CHANNEL}:${agent}`,
  agent,
  name,
  items,
  live: none,
})

const channelOf = (items: readonly Item[]) => ({
  items,
  view: conversationView(items, none),
})
const draw = (items: readonly Item[], feeds: readonly SeatFeed[]) => {
  const channel = channelOf(items)
  return seatedTurns(channel.view, channel.items, feeds)
}
const answers = (blocks: ReturnType<typeof draw>['blocks']) =>
  blocks.flatMap((b) => b.turn.answer.map((a) => a.text))

/** A seat that did the same work as another, with the same item identifiers. */
const same = (agent: string, name: string, text: string) =>
  feed(agent, name, [
    woken('channel:m1', 1, 'm1', 'Both, sort'),
    ...search('c1', 2),
    found('c1', 4),
    item('t1', 5, { kind: 'text', text }),
  ])

describe('the work of a Wicamarade in a channel', () => {
  const seat = `${CHANNEL}:cook`

  test('shows as a turn under its crab, after the message it answers, with its steps and its reply once', () => {
    const asked = person('m1', 0, 'Cook, sort the boxes')
    const mine = feed('cook', 'Cook', [
      woken('channel:m1', 1, 'm1', 'Cook, sort the boxes'),
      ...search('c1', 2),
      found('c1', 4),
      item('t1', 5, { kind: 'text', text: 'All thirty boxes are sorted.' }),
    ])
    const { blocks, keys } = draw(
      [asked, posted(seat, 't1', 6, 'All thirty boxes are sorted.')],
      [mine],
    )
    expect(blocks.map((b) => [b.of?.feed.name ?? null, b.turn.start?.type ?? null])).toEqual([
      [null, 'person'],
      ['Cook', null],
    ])
    const turn = blocks[1]!.turn
    expect(turn.steps.map((s) => s.type)).toEqual(['tool'])
    // The reply is the turn's answer, and the channel's copy of it is not drawn beside it.
    expect(answers(blocks)).toEqual(['All thirty boxes are sorted.'])
    expect([...keys].filter((key) => key.startsWith('said:'))).toEqual([])
  })

  test('shows while it works, last, with the Wicamarade working and nothing of its reply yet', () => {
    const { blocks, working, waiting } = draw(
      [person('m1', 0, 'Cook, sort the boxes')],
      [
        feed('cook', 'Cook', [
          woken('channel:m1', 1, 'm1', 'Cook, sort the boxes'),
          ...search('c1', 2),
        ]),
      ],
    )
    expect(blocks.at(-1)?.turn).toMatchObject({ running: true, answer: [] })
    expect(blocks.at(-1)?.of?.view.doing).toBe('Searching its notes…')
    expect(working).toBe(true)
    expect(waiting).toBe(false)
  })

  test('shows its request in its own turn, which makes the channel wait for the person', () => {
    const { blocks, working, waiting } = draw(
      [person('m1', 0, 'Cook, write it down')],
      [
        feed('cook', 'Cook', [
          woken('channel:m1', 1, 'm1', 'Cook, write it down'),
          item('call-w', 2, { kind: 'tool_call', callId: 'w', tool: 'write_note', input: {} }),
          item('perm-w', 3, { kind: 'permission', callId: 'w', answer: 'pending' }),
        ]),
      ],
    )
    expect(blocks.at(-1)?.turn.requests.map((r) => r.type)).toEqual(['approval'])
    expect(waiting).toBe(true)
    expect(working).toBe(false)
  })

  test('keeps what a stop cut: the work done, and who stopped it, with no reply in the channel', () => {
    const { blocks } = draw(
      [person('m1', 0, 'Cook, sort the boxes')],
      [
        feed('cook', 'Cook', [
          woken('channel:m1', 1, 'm1', 'Cook, sort the boxes'),
          ...search('c1', 2),
          found('c1', 4),
          item('stop', 5, { kind: 'interrupted', meta: { [STOPPED_BY_META]: { kind: 'person' } } }),
        ]),
      ],
    )
    const turn = blocks.at(-1)!.turn
    expect(turn.steps.map((s) => s.type)).toEqual(['tool'])
    expect(turn.ends.map((e) => e.type)).toEqual(['interrupted'])
    expect(turn.running).toBe(false)
  })

  test('puts each turn where it happened, among the person’s messages and the others’ replies', () => {
    const cook = feed('cook', 'Cook', [
      woken('channel:m1', 1, 'm1', 'Cook, one'),
      item('t1', 2, { kind: 'text', text: 'First.' }),
      woken('channel:m2', 11, 'm2', 'Cook, two'),
      item('t2', 12, { kind: 'text', text: 'Second.' }),
    ])
    const { blocks } = draw(
      [
        person('m1', 0, 'Cook, one'),
        posted(seat, 't1', 3, 'First.'),
        person('m2', 10, 'Cook, two'),
        posted(seat, 't2', 13, 'Second.'),
      ],
      [cook],
    )
    expect(blocks.map((b) => b.turn.start?.type ?? b.turn.answer.at(0)?.text)).toEqual([
      'person',
      'First.',
      'person',
      'Second.',
    ])
  })

  test('leaves out what a seat only read, and what answers a message the channel no longer holds', () => {
    const { blocks } = draw(
      [person('m2', 5, 'Cook, the new one')],
      [
        feed('cook', 'Cook', [
          told('channel:x', 1, 'x', 'Garden wrote in the channel: hello'),
          woken('channel:m1', 2, 'm1', 'Cook, the old one'),
          item('t1', 3, { kind: 'text', text: 'Old answer.' }),
        ]),
      ],
    )
    expect(blocks.map((b) => b.of)).toEqual([null])
  })

  test('shows a choice not to answer another Wicamarade as its work, with nothing said', () => {
    const garden = `${CHANNEL}:garden`
    const thanks = posted(garden, 'g1', 3, 'Thanks, Cook!')
    const cook = feed('cook', 'Cook', [
      woken('channel:m1', 1, 'm1', 'Cook, sort the boxes'),
      item('t1', 2, { kind: 'text', text: 'Sorted.' }),
      item('channel:said', 4, {
        kind: 'agent_message',
        agent: 'garden',
        trust: 'known',
        parts: [{ type: 'text', text: 'Thanks, Cook!' }],
        meta: { wake: { kind: 'agent', agentId: 'garden', said: thanks.id } },
      }),
      item('call-q', 5, { kind: 'tool_call', callId: 'q', tool: 'stay_silent', input: {} }),
      item('result-q', 6, {
        kind: 'tool_result',
        callId: 'q',
        output: [{ type: 'text', text: 'You stay silent.' }],
      }),
      item('t2', 7, { kind: 'text', text: 'You are welcome.' }),
    ])
    const { blocks, working } = draw(
      [person('m1', 0, 'Cook, sort the boxes'), posted(seat, 't1', 2, 'Sorted.'), thanks],
      [cook],
    )
    // Its choice is a step of its last turn, after the thanks; what it wrote then was posted nowhere.
    const last = blocks.at(-1)!
    expect(last.of?.feed.name).toBe('Cook')
    expect(last.turn.steps.map((s) => s.type)).toEqual(['tool'])
    expect(last.turn.answer).toEqual([])
    expect(answers(blocks)).toEqual(['Sorted.'])
    // The thanks it chose not to answer stays in the channel, as Garden said it.
    expect(blocks.some((b) => b.of === null && b.turn.start?.key === thanks.id)).toBe(true)
    expect(working).toBe(false)
  })

  test('keeps the entries of two seats apart, though their journals reuse the same identifiers', () => {
    const { blocks, keys } = draw(
      [person('m1', 0, 'Both, sort')],
      [same('cook', 'Cook', 'Cook is done.'), same('garden', 'Garden', 'Garden is done.')],
    )
    const own = blocks.filter((b) => b.of !== null)
    expect(own).toHaveLength(2)
    const seen = own.flatMap((b) => [b.turn.key, ...b.turn.steps.map((s) => s.key)])
    expect(new Set(seen).size).toBe(seen.length)
    expect(keys.size).toBeGreaterThanOrEqual(seen.length)
  })
})
