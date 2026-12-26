// What the page counts as seen at once and saves afterwards in the person's account (ADR 0075):
// nothing seen is lost to a network that fails, a page that closes or another device.

import { describe, expect, jest, test } from 'bun:test'
import type { SeenMark } from '@workers-intelligence-commons/wica-client/api'
import { createSeen } from '../src/rooms/seen.ts'

const mark = (journal: string, upTo: number, alone: readonly number[] = []): SeenMark => ({
  journal,
  upTo,
  alone,
})

/** A browser's storage, which lives as long as the test. */
function browser(): Storage {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
    clear: () => kept.clear(),
    key: (i) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size
    },
  }
}

const failing = async () => ({ ok: false, retry: true }) as const

/** Lets the timers of `ms` pass, and what they started end. */
async function pass(ms: number) {
  jest.advanceTimersByTime(ms)
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

async function withClock(body: () => Promise<void>) {
  jest.useFakeTimers()
  try {
    await body()
  } finally {
    jest.useRealTimers()
  }
}

describe('what the person has seen, on one page', () => {
  test('counts at once, and is saved together afterwards', () =>
    withClock(async () => {
      const sent: (readonly SeenMark[])[] = []
      const seen = createSeen({
        person: 'ada',
        storage: browser(),
        save: async (marks) => {
          sent.push(marks)
          return { ok: true }
        },
      })
      let told = 0
      seen.subscribe(() => told++)
      seen.mark(mark('garden', 2))
      seen.mark(mark('garden', 0, [5]))
      seen.mark(mark('papers', 1))
      expect(seen.of('garden')).toEqual(mark('garden', 2, [5]))
      expect(told).toBe(3)
      expect(sent).toEqual([])
      await pass(1000)
      expect(sent).toEqual([[mark('garden', 2, [5]), mark('papers', 1)]])
      // What is seen already is neither told nor sent again.
      seen.mark(mark('garden', 1))
      await pass(100_000)
      expect(told).toBe(3)
      expect(sent).toHaveLength(1)
      seen.stop()
    }))

  test('is sent again quietly until Wica takes it, and by the next page after this one closed', () =>
    withClock(async () => {
      const storage = browser()
      let tries = 0
      const offline = createSeen({
        person: 'ada',
        storage,
        save: async () => {
          tries++
          throw new Error('offline')
        },
      })
      offline.mark(mark('garden', 2))
      await pass(1000)
      expect(tries).toBe(1)
      await pass(3000)
      expect(tries).toBe(2)
      offline.stop()
      await pass(200_000)
      expect(tries).toBe(2)

      const sent: (readonly SeenMark[])[] = []
      const save = async (marks: readonly SeenMark[]) => {
        sent.push(marks)
        return { ok: true } as const
      }
      // Another account on this browser is told and sends nothing of it.
      const other = createSeen({ person: 'bob', storage, save })
      await pass(1000)
      expect(other.of('garden')).toBeNull()
      expect(sent).toEqual([])
      const back = createSeen({ person: 'ada', storage, save })
      expect(back.of('garden')).toEqual(mark('garden', 2))
      await pass(1000)
      expect(sent).toEqual([[mark('garden', 2)]])
      expect(storage).toHaveLength(0)
      other.stop()
      back.stop()
    }))

  test('follows the other devices, without losing what is only here yet', () =>
    withClock(async () => {
      const seen = createSeen({
        person: 'ada',
        storage: browser(),
        save: async () => ({ ok: false, retry: true }),
      })
      seen.mark(mark('garden', 2))
      seen.follow([mark('garden', 0, [6]), mark('papers', 4)])
      expect(seen.of('garden')).toEqual(mark('garden', 2, [6]))
      expect(seen.of('papers')).toEqual(mark('papers', 4))
      const before = seen.of('garden')
      seen.follow([mark('garden', 2, [6]), mark('papers', 4)])
      // The same object, so that nothing draws again for nothing.
      expect(seen.of('garden')).toBe(before)
      seen.stop()
    }))

  test('two pages of one browser keep what each of them saw', () =>
    withClock(async () => {
      const storage = browser()
      const one = createSeen({ person: 'ada', storage, save: failing })
      const two = createSeen({ person: 'ada', storage, save: failing })
      one.mark(mark('garden', 0, [3]))
      two.mark(mark('garden', 0, [5]))
      two.mark(mark('papers', 1))
      one.stop()
      two.stop()
      const next = createSeen({ person: 'ada', storage, save: failing })
      expect(next.of('garden')).toEqual(mark('garden', 0, [3, 5]))
      expect(next.of('papers')).toEqual(mark('papers', 1))
      next.stop()
    }))

  test('does not send again what Wica cannot read', () =>
    withClock(async () => {
      let tries = 0
      const storage = browser()
      const seen = createSeen({
        person: 'ada',
        storage,
        save: async () => {
          tries++
          return { ok: false, retry: false }
        },
      })
      seen.mark(mark('garden', 1))
      await pass(500_000)
      expect(tries).toBe(1)
      expect(storage).toHaveLength(0)
      seen.stop()
    }))
})
