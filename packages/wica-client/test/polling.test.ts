// A follower over HTTP reads instead of a socket, for a guest's key that a socket cannot carry: it
// holds the same entries a socket would give, picks up each change at its next read, and stops on
// a refusal.

import { expect, test } from 'bun:test'
import type { StreamRead } from '../src/api/protocol.ts'
import { fail, ok } from '../src/result.ts'
import { followStream, type StreamStatus, type Timers } from '../src/sync/follower.ts'
import { pollingConnect, type ReadStream } from '../src/sync/polling.ts'
import type { Change, Json } from '../src/sync/protocol.ts'
import { memoryReplicaStore } from '../src/sync/stores.ts'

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
  /** Moves the clock, letting the reads that answer meanwhile settle. */
  const advance = async (ms: number) => {
    const end = now + ms
    for (;;) {
      await Bun.sleep(0)
      const due = pending.filter((t) => t.at <= end).toSorted((a, b) => a.at - b.at)[0]
      if (!due) break
      pending = pending.filter((t) => t !== due)
      now = Math.max(now, due.at)
      due.run()
    }
    now = end
    await Bun.sleep(0)
  }
  return { timers, advance }
}

/** A stream on Wica's side, read the way its HTTP route answers. */
function stream() {
  const changes: Change[] = []
  let refusal: string | null = null
  const reads: (number | null)[] = []
  const read: ReadStream = async (_name, after) => {
    reads.push(after)
    if (refusal !== null) return fail({ _tag: refusal })
    const head = changes.length
    if (after === null) {
      const entries = new Map<string, Json>()
      for (const change of changes)
        if (change.op === 'put') entries.set(change.key, change.value)
        else entries.delete(change.key)
      return ok({
        kind: 'reload',
        head,
        entries: [...entries].map(([key, value]) => ({ key, value })),
      } satisfies StreamRead)
    }
    return ok({ kind: 'changes', head, changes: changes.slice(after) } satisfies StreamRead)
  }
  return {
    read,
    reads,
    put: (key: string, value: Json) =>
      changes.push({ position: changes.length + 1, key, op: 'put', value }),
    refuse: (tag: string | null) => void (refusal = tag),
  }
}

function follow(read: ReadStream, timers: Timers) {
  const statuses: StreamStatus[] = []
  const follower = followStream({
    stream: 'conversation:c1',
    connect: pollingConnect(read, timers, 1000),
    timers,
    random: () => 0.5,
    store: memoryReplicaStore(),
    onEvent: (event) => {
      if (event.type === 'status') statuses.push(event.status)
    },
  })
  return { follower, statuses }
}

test('the follower reads the whole stream first, then each change at the next read', async () => {
  const { timers, advance } = manualTimers()
  const wica = stream()
  wica.put('a', 1)
  const { follower } = follow(wica.read, timers)
  await advance(0)
  expect(follower.status()).toBe('live')
  expect([...follower.replica.entries]).toEqual([['a', 1]])

  wica.put('b', 2)
  await advance(999)
  expect(follower.replica.entries.has('b')).toBe(false)
  await advance(1)
  expect([...follower.replica.entries]).toEqual([
    ['a', 1],
    ['b', 2],
  ])
  // After the reload, each read asks only for what follows the position it holds.
  expect(wica.reads).toEqual([null, 1])
  follower.close()
})

test('a refusal leaves the follower forbidden and reading nothing more', async () => {
  const { timers, advance } = manualTimers()
  const wica = stream()
  wica.refuse('Forbidden')
  const { follower, statuses } = follow(wica.read, timers)
  await advance(0)
  expect(follower.status()).toBe('forbidden')
  const reads = wica.reads.length
  await advance(60_000)
  expect(wica.reads.length).toBe(reads)
  expect(statuses.at(-1)).toBe('forbidden')
})

test('a read that fails is tried again later, from the position the follower holds', async () => {
  const { timers, advance } = manualTimers()
  const wica = stream()
  wica.put('a', 1)
  const { follower } = follow(wica.read, timers)
  await advance(0)
  wica.refuse('NetworkFailed')
  await advance(1000)
  expect(follower.status()).toBe('connecting')
  wica.refuse(null)
  wica.put('b', 2)
  await advance(60_000)
  expect(follower.status()).toBe('live')
  expect(follower.replica.entries.get('b')).toBe(2)
  expect(wica.reads.at(-1)).toBe(2)
  follower.close()
})
