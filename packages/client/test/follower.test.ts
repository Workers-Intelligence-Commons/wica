// The follower of one stream against a scripted server: it resumes from the position it holds after
// a cut, after a reload of the page (from its store), and after Wica asked for a fresh
// credential, instead of downloading the whole stream again (ADR 0011).

import { expect, test } from 'bun:test'
import {
  type ClientSocket,
  type Connect,
  followStream,
  type SocketHandlers,
  type Timers,
} from '../src/sync/follower.ts'
import type { ClientMessage, WicaMessage } from '../src/sync/protocol.ts'
import {
  type KeyValueStorage,
  memoryReplicaStore,
  storageReplicaStore,
} from '../src/sync/stores.ts'

/** Timers that run only when the test moves the clock. */
function manualTimers() {
  let now = 0
  let pending: { at: number; run: () => void }[] = []
  const timers: Timers = {
    now: () => now,
    setTimeout(run, ms) {
      const timer = { at: now + ms, run }
      pending.push(timer)
      return () => void (pending = pending.filter((t) => t !== timer))
    },
  }
  const advance = (ms: number) => {
    now += ms
    for (;;) {
      const due = pending.filter((t) => t.at <= now).toSorted((a, b) => a.at - b.at)[0]
      if (!due) return
      pending = pending.filter((t) => t !== due)
      due.run()
    }
  }
  return { timers, advance }
}

/** A server that records each socket's messages and answers only when told to. */
function scriptedWica() {
  const sockets: { handlers: SocketHandlers; sent: ClientMessage[]; closed: boolean }[] = []
  const connect: Connect = (_stream, handlers) => {
    const socket = { handlers, sent: [] as ClientMessage[], closed: false }
    sockets.push(socket)
    queueMicrotask(() => handlers.open())
    return {
      send: (text) => socket.sent.push(JSON.parse(text) as ClientMessage),
      close: () => void (socket.closed = true),
    } satisfies ClientSocket
  }
  const last = () => sockets.at(-1)!
  return {
    connect,
    sockets,
    /** The `after` of each socket's `open` messages. */
    opens: () => sockets.map((s) => s.sent.flatMap((m) => (m.t === 'open' ? [m.after] : []))),
    say: (message: WicaMessage) => last().handlers.message(JSON.stringify(message)),
    attempt: () => {
      const open = last().sent.findLast((m) => m.t === 'open')
      if (open?.t !== 'open') throw new Error('no open yet')
      return open.attempt
    },
    cut: () => last().handlers.close(),
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

async function following(store = memoryReplicaStore()) {
  const wica = scriptedWica()
  const clock = manualTimers()
  const follower = followStream({
    stream: 'index:ada',
    connect: wica.connect,
    timers: clock.timers,
    random: () => 0,
    store,
    onEvent: () => {},
  })
  await tick()
  await tick()
  return { wica, clock, follower, store }
}

/** Wica answers the current opening with the stream at position 2. */
function serveTwoChanges(wica: ReturnType<typeof scriptedWica>) {
  wica.say({
    t: 'reload',
    attempt: wica.attempt(),
    head: 1,
    part: 0,
    parts: 1,
    entries: [{ key: 'a1', value: { name: 'Ada' } }],
  })
  wica.say({
    t: 'changes',
    attempt: wica.attempt(),
    changes: [{ position: 2, key: 'a2', op: 'put', value: { name: 'Bo' } }],
  })
}

test('after a cut, the follower opens again from the position it holds', async () => {
  const { wica, clock, follower } = await following()
  serveTwoChanges(wica)
  wica.cut()
  clock.advance(1_000)
  await tick()
  expect(wica.opens()).toEqual([[null], [2]])
  follower.close()
})

test('after a sleep that left the socket silent, the follower opens again from its position', async () => {
  const { wica, clock, follower } = await following()
  serveTwoChanges(wica)
  // The device slept: nothing came, and the socket never said it closed.
  for (let i = 0; i < 10; i++) clock.advance(15_000)
  await tick()
  expect(wica.sockets.length).toBeGreaterThan(1)
  expect(new Set(wica.opens().slice(1).flat())).toEqual(new Set([2]))
  follower.close()
})

test('after a reload of the page, the follower opens from the position its store kept', async () => {
  const first = await following()
  serveTwoChanges(first.wica)
  first.follower.close()
  await tick()
  const second = await following(first.store)
  expect(second.wica.opens()).toEqual([[2]])
  second.follower.close()
})

test('when Wica asks for a fresh credential, the follower keeps its replica and opens a new socket', async () => {
  const { wica, clock, follower } = await following()
  serveTwoChanges(wica)
  wica.say({ t: 'closed', attempt: wica.attempt(), reason: 'reauthenticate' })
  expect(follower.status()).not.toBe('forbidden')
  expect(follower.replica.entries.size).toBe(2)
  clock.advance(1_000)
  await tick()
  expect(wica.sockets).toHaveLength(2)
  expect(wica.opens()).toEqual([[null], [2]])
  follower.close()
})

/** A storage that outlives the page, as IndexedDB does, kept in a map. */
function deviceStorage(): KeyValueStorage & { held: Map<string, string> } {
  const held = new Map<string, string>()
  return {
    held,
    getItem: async (key) => held.get(key) ?? null,
    setItem: async (key, value) => void held.set(key, value),
    removeItem: async (key) => void held.delete(key),
    keys: async () => [...held.keys()],
  }
}

test('a page loaded again reads its replica from the device and resumes from its position', async () => {
  const storage = deviceStorage()
  const first = await following(storageReplicaStore(storage))
  serveTwoChanges(first.wica)
  first.follower.close()
  await tick()
  // A new page: a new client and a new store over the same device storage.
  const second = await following(storageReplicaStore(storage))
  expect(second.wica.opens()).toEqual([[2]])
  expect([...second.follower.replica.entries.keys()].toSorted()).toEqual(['a1', 'a2'])
  second.follower.close()
})

test('signing out forgets every replica the device kept, and a broken one is taken as absent', async () => {
  const storage = deviceStorage()
  storage.held.set('other', 'kept')
  const store = storageReplicaStore(storage)
  await store.save('index:ada', { position: 3, entries: [] })
  const [key] = [...storage.held.keys()].filter((k) => k !== 'other')
  await storage.setItem(key!.replace('index:ada', 'broken'), '{not json')
  expect(await store.load('broken')).toBeNull()
  await store.forgetAll()
  await store.save('index:ada', { position: 4, entries: [] })
  expect([...storage.held.keys()]).toEqual(['other'])
})

test('the copies kept before Wica hid the secrets of calls leave the device at the first read', async () => {
  const storage = deviceStorage()
  storage.held.set('wica:replica:conversation:a', '{"position":3,"entries":[]}')
  storage.held.set('other', 'kept')
  expect(await storageReplicaStore(storage).load('conversation:a')).toBeNull()
  expect([...storage.held.keys()]).toEqual(['other'])
})
