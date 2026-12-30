// The messages written while Wica is out of reach, as the page keeps and sends them (ADR 0105). Wica
// is played: how it takes a message once is tested on the real one. The storage of the browser is
// played too, so what a full or closed one does is left unchecked.

import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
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
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
// Another tab says what it did through the window, and none is open here.
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { addEventListener: () => undefined, removeEventListener: () => undefined },
})
const { dropUnsent, keepUnsent, sendAgain, sendUnsent, sendWaiting, unsentBy, waitsIn } =
  await import('../src/conversation/unsent.ts')

afterAll(() => {
  if (original === undefined) delete (globalThis as { localStorage?: Storage }).localStorage
  else Object.defineProperty(globalThis, 'localStorage', original)
  if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window
  else Object.defineProperty(globalThis, 'window', originalWindow)
})

type Body = { readonly id: string; readonly as: string; readonly again?: true }
let received: Body[]
/** What Wica answers to a message; it takes it when this says nothing. */
let answers: (body: Body) => ClientFailure | undefined | Promise<ClientFailure | undefined>
let session: string | null
let refused: string[]
const client = {
  connection: { status: () => 'live' },
  async send(_room: string, body: Body) {
    received.push(body)
    const failure = await answers(body)
    return failure === undefined ? { ok: true, value: { id: body.id } } : { ok: false, failure }
  },
  session: async () =>
    session === null
      ? { ok: false, failure: { _tag: 'Unauthenticated' } }
      : { ok: true, value: { personId: session } },
} as unknown as WicaClient

const writes = (id: string, person = 'ada', room = 'room') =>
  keepUnsent({ id, person, room, text: id, after: null, branch: 'room', seen: ['last'] })
const leave = (person = 'ada') =>
  sendUnsent(client, person, 'room', ({ id }) => void refused.push(id))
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

/** Has everything leave by itself, as a page open does, until the test ends. */
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})
const opens = () => {
  const signedOut: string[] = []
  stops.push(
    sendWaiting({
      client,
      person: 'ada',
      onRefused: ({ id }) => void refused.push(id),
      onSignedOut: ({ _tag }) => void signedOut.push(_tag),
      againMs: 5,
    }),
  )
  return signedOut
}
const until = async (holds: () => boolean) => {
  for (let tries = 0; tries < 200 && !holds(); tries++) await Bun.sleep(5)
  expect(holds()).toBe(true)
}

test('a conversation that keeps failing, or gets no answer, holds back no other', async () => {
  for (const [id, room] of [
    ['fails-1', 'failing'],
    ['silent-1', 'silent'],
    ['fails-2', 'failing'],
    ['well-1', 'well'],
    ['well-2', 'well'],
  ] as const)
    writes(id, 'ada', room)
  let fails = true
  answers = ({ id }) =>
    id === 'silent-1'
      ? new Promise(() => undefined)
      : id === 'fails-1' && fails
        ? ({ _tag: 'NetworkFailed' } as ClientFailure)
        : undefined
  opens()
  await until(() => !waitsIn('ada', 'well'))
  // One written meanwhile leaves too, and the one that fails is tried again by itself.
  writes('well-3', 'ada', 'well')
  await until(() => !waitsIn('ada', 'well') && ids().filter((id) => id === 'fails-1').length > 2)
  expect(ids().filter((id) => id.startsWith('well'))).toEqual(['well-1', 'well-2', 'well-3'])
  // The order holds inside the one that fails.
  expect(ids()).not.toContain('fails-2')
  fails = false
  await until(() => !waitsIn('ada', 'failing'))
  expect(ids().at(-1)).toBe('fails-2')
  expect(waitsIn('ada', 'silent')).toBe(true)
})

test('someone signed out is told once, however many conversations wait', async () => {
  for (const room of ['one', 'two', 'three']) writes(`in-${room}`, 'ada', room)
  session = null
  answers = () => ({ _tag: 'Unauthenticated' }) as ClientFailure
  const signedOut = opens()
  await until(() => ids().length === 3)
  await Bun.sleep(20)
  expect(signedOut).toEqual(['Unauthenticated'])
  expect(ids()).toHaveLength(3)
})

test('signed out, one conversation answered after another tries neither again', async () => {
  for (const room of ['fast', 'slow']) writes(room, 'ada', room)
  session = null
  answers = async ({ id }) => {
    await Bun.sleep(id === 'slow' ? 20 : 0)
    return { _tag: 'Unauthenticated' } as ClientFailure
  }
  opens()
  await Bun.sleep(100)
  expect(ids()).toEqual(['fast', 'slow'])
  // What they write next is sent, after what waited there.
  answers = () => undefined
  writes('next', 'ada', 'fast')
  await until(() => !waitsIn('ada', 'fast'))
  expect(ids()).toEqual(['fast', 'slow', 'fast', 'next'])
})
