// The messages written while Wica is out of reach, as the page keeps and sends them (ADR 0105). Wica
// is played: how it takes a message once is tested on the real one. The storage of the browser is
// played too, so what a full or closed one does is left unchecked.

import { afterAll, beforeEach, expect, test } from 'bun:test'
import type { ClientFailure, WicaClient } from '@workers-intelligence-commons/wica-client'

const kept = new Map<string, string>()
const storage = new Proxy({} as Storage, {
  get: (_, name) =>
    ({
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    })[name as string],
  ownKeys: () => [...kept.keys()],
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
})
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
const { dropUnsent, keepUnsent, sendAgain, sendUnsent, unsentBy, waitsIn } =
  await import('../src/conversation/unsent.ts')

afterAll(() => {
  if (original === undefined) delete (globalThis as { localStorage?: Storage }).localStorage
  else Object.defineProperty(globalThis, 'localStorage', original)
})

type Body = { readonly id: string; readonly as: string; readonly again?: true }
let received: Body[]
/** What Wica answers to a message; it takes it when this says nothing. */
let answers: (body: Body) => ClientFailure | undefined
let session: string | null
let refused: string[]
const client = {
  connection: { status: () => 'live' },
  async send(_room: string, body: Body) {
    received.push(body)
    const failure = answers(body)
    return failure === undefined ? { ok: true, value: { id: body.id } } : { ok: false, failure }
  },
  session: async () =>
    session === null
      ? { ok: false, failure: { _tag: 'Unauthenticated' } }
      : { ok: true, value: { personId: session } },
} as unknown as WicaClient

const writes = (id: string, person = 'ada', room = 'room') =>
  keepUnsent({ id, person, room, text: id, after: null, branch: 'room', seen: ['last'] })
const leave = (person = 'ada') => sendUnsent(client, person, ({ id }) => void refused.push(id))
const ids = () => received.map(({ id }) => id)

beforeEach(() => {
  for (const key of kept.keys()) {
    const it = JSON.parse(kept.get(key)!) as Parameters<typeof dropUnsent>[0]
    if (key.startsWith('wica:unsent:')) dropUnsent(it)
  }
  received = []
  refused = []
  session = 'ada'
  answers = () => undefined
})

test('they leave one after the other, in the order they were written, and once', async () => {
  for (const id of ['c', 'a', 'b']) writes(id)
  expect(await Promise.all([leave(), leave()])).toEqual([{ end: 'done' }, { end: 'done' }])
  expect(ids()).toEqual(['c', 'a', 'b'])
  expect(received.every((it) => it.as === 'ada' && it.again === undefined)).toBe(true)
  expect(waitsIn('ada', 'room')).toBe(false)
})

test('one whose answer was lost waits, holds the next ones back, and says so when it leaves again', async () => {
  writes('first')
  writes('second')
  answers = () => ({ _tag: 'NetworkFailed' }) as ClientFailure
  expect(await leave()).toEqual({ end: 'later' })
  expect(ids()).toEqual(['first'])
  answers = () => undefined
  await leave()
  expect(received.slice(1).map(({ id, again }) => [id, again])).toEqual([
    ['first', true],
    ['second', undefined],
  ])
})

test('one Wica refuses keeps its words, the others leave, and it leaves again when asked', async () => {
  writes('refused')
  writes('taken')
  answers = ({ id }) => (id === 'refused' ? ({ _tag: 'Forbidden' } as ClientFailure) : undefined)
  expect(await leave()).toEqual({ end: 'done' })
  expect([ids(), refused]).toEqual([['refused', 'taken'], ['refused']])
  expect(unsentBy('refused')).toMatchObject({ text: 'refused', refused: { _tag: 'Forbidden' } })
  answers = () => undefined
  sendAgain(unsentBy('refused')!)
  await leave()
  expect(ids()).toEqual(['refused', 'taken', 'refused'])
  expect(unsentBy('refused')).toBeUndefined()
})

test('they wait for the one who wrote them when someone else is signed in', async () => {
  writes('of-ada')
  writes('of-bob', 'bob')
  await leave('bob')
  expect(ids()).toEqual(['of-bob'])
  // Someone else signed in while Ada's page was open, and may not open the room.
  session = 'bob'
  for (const failure of ['Unauthenticated', 'Forbidden'] as const) {
    answers = () => ({ _tag: failure }) as ClientFailure
    expect(await leave()).toMatchObject({ end: 'signed-out' })
  }
  expect(unsentBy('of-ada')?.refused).toBeUndefined()
  expect(waitsIn('ada', 'room')).toBe(true)
})
