import { describe, expect, test } from 'bun:test'
import type { ModelEvent, ModelPort, ModelRequest } from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import { sqliteQuotaStore } from '../src/quotas/adapters/sqlite/store.ts'
import { quotaStoreConformance } from '../src/quotas/conformance.ts'
import { quotaModel, tokenCost } from '../src/quotas/model.ts'
import { quotaPath, type QuotaPeriod, type Quotas } from '../src/quotas/port.ts'
import { createQuotas, periodStart } from '../src/quotas/quotas.ts'
import { budgetPath } from '../src/agents/runner.ts'
import type { AgentStore, Conversation } from '../src/agents/port.ts'
import { fail, ok } from '../src/result.ts'
import { knowing } from '../src/known-rows.ts'
import { databases } from './storage.ts'

quotaStoreConformance(databases)

const KNOWN = {
  people: ['ada', 'bob', 'solo'],
  organizations: ['acme'],
  rooms: { a1: 'ada', a2: 'ada' },
}

const week: QuotaPeriod = { kind: 'week', startsOn: 1 }
// A Saturday, in the week that started on Monday 2026-11-30.
const now = new Date('2026-12-05T10:00:00Z')

async function open(
  options = { period: week, dailyWakes: () => 3 },
): Promise<{ quotas: Quotas; close: () => Promise<void> }> {
  const { db, close } = await databases.sqlite()
  return { quotas: createQuotas(sqliteQuotaStore(await knowing(db, KNOWN)), options), close }
}

const ada = quotaPath({ organizationId: 'acme', personId: 'ada' })
const bob = quotaPath({ organizationId: 'acme', personId: 'bob' })
const adaAgent = quotaPath({ organizationId: 'acme', personId: 'ada', agentId: 'a1' })
const acme = [{ kind: 'organization', id: 'acme' }] as const

const exceededAt = (result: Awaited<ReturnType<Quotas['check']>>) =>
  result.ok ? null : result.failure._tag === 'QuotaExceeded' ? result.failure.path : result.failure

const tag = async (p: Promise<{ ok: boolean; failure?: { _tag: string } }>) =>
  (await p).failure?._tag

describe('hierarchical caps', () => {
  test('a member capped at a share of their organization stops at that share', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(acme, { kind: 'amount', amount: 100 })
    await quotas.setCap(ada, { kind: 'share', share: 0.25 })
    await quotas.record(ada, 24, now)
    const room = await quotas.check(ada, now)
    expect(room.ok && room.value.map((r) => [r.limit, r.used])).toEqual([
      [null, 24],
      [100, 24],
      [25, 24],
    ])
    await quotas.record(ada, 1, now)
    expect(exceededAt(await quotas.check(ada, now))).toEqual(ada)
    expect(exceededAt(await quotas.check(bob, now))).toBeNull()
    await close()
  })

  test('reads each node’s cap, limit and spending, even once it has no room left', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(acme, { kind: 'amount', amount: 100 })
    await quotas.setCap(ada, { kind: 'share', share: 0.25 })
    await quotas.record(ada, 30, now)
    expect(await quotas.spending([acme, ada, bob, []], now)).toEqual({
      ok: true,
      value: [
        { path: acme, cap: { kind: 'amount', amount: 100 }, limit: 100, used: 30 },
        { path: ada, cap: { kind: 'share', share: 0.25 }, limit: 25, used: 30 },
        { path: bob, cap: null, limit: 100, used: 0 },
        { path: [], cap: null, limit: null, used: 30 },
      ],
    })
    // Another period starts with nothing spent.
    const later = await quotas.spending([ada], new Date('2026-12-08T10:00:00Z'))
    expect(later.ok && later.value[0]?.used).toBe(0)
    expect(await tag(quotas.spending([[{ kind: 'person', id: '' }]], now))).toBe('InvalidPath')
    await close()
  })

  test('an agent’s usage counts at its person, its organization and the instance', async () => {
    const { quotas, close } = await open()
    await quotas.setCap([], { kind: 'amount', amount: 10 })
    await quotas.record(adaAgent, 4, now)
    await quotas.record(bob, 6, now)
    // The instance is spent, so every call stops there, whatever room is left below it.
    expect(exceededAt(await quotas.check(adaAgent, now))).toEqual([])
    expect(exceededAt(await quotas.check([{ kind: 'person', id: 'solo' }], now))).toEqual([])
    await close()
  })

  test('shares are caps, not reservations, so siblings may share more than their parent', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(acme, { kind: 'amount', amount: 10 })
    await quotas.setCap(ada, { kind: 'share', share: 0.75 })
    await quotas.setCap(bob, { kind: 'share', share: 0.75 })
    await quotas.record(ada, 6, now)
    expect(exceededAt(await quotas.check(bob, now))).toBeNull()
    await quotas.record(bob, 4, now)
    // Bob has spent 4 of his 7.5, but the organization has spent its 10.
    expect(exceededAt(await quotas.check(bob, now))).toEqual(acme)
    await close()
  })

  test('a node’s limit is never above its parent’s, and a share of no limit is no limit', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(ada, { kind: 'share', share: 0.5 })
    await quotas.setCap(acme, { kind: 'amount', amount: 10 })
    await quotas.setCap(adaAgent, { kind: 'amount', amount: 50 })
    const room = await quotas.check(adaAgent, now)
    expect(room.ok && room.value.map((r) => r.limit)).toEqual([null, 10, 5, 5])
    await quotas.setCap(acme, null)
    const unlimited = await quotas.check(adaAgent, now)
    expect(unlimited.ok && unlimited.value.map((r) => r.limit)).toEqual([null, null, null, 50])
    await close()
  })

  test('usage of an earlier period does not count', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(ada, { kind: 'amount', amount: 5 })
    await quotas.record(ada, 5, new Date('2026-11-29T23:59:59Z'))
    expect(exceededAt(await quotas.check(ada, now))).toBeNull()
    await quotas.record(ada, 5, new Date('2026-11-30T00:00:00Z'))
    expect(exceededAt(await quotas.check(ada, now))).toEqual(ada)
    await close()
  })

  test('refuses a share for the instance, a negative cap and a malformed path', async () => {
    const { quotas, close } = await open()
    expect(await tag(quotas.setCap([], { kind: 'share', share: 0.5 }))).toBe('InvalidCap')
    expect(await tag(quotas.setCap(ada, { kind: 'share', share: 1.5 }))).toBe('InvalidCap')
    expect(await tag(quotas.setCap(ada, { kind: 'amount', amount: -1 }))).toBe('InvalidCap')
    expect(
      await tag(quotas.setCap([{ kind: 'person', id: '' }], { kind: 'amount', amount: 1 })),
    ).toBe('InvalidPath')
    expect(await tag(quotas.record([...adaAgent].toReversed(), 1, now))).toBe('InvalidPath')
    await close()
  })
})

describe('periods', () => {
  test('start at midnight UTC of the day, of the week’s first day, or of the month', () => {
    const at = new Date('2026-12-05T23:30:00Z')
    expect(periodStart({ kind: 'day' }, at)).toEqual(new Date('2026-12-05T00:00:00Z'))
    expect(periodStart({ kind: 'week', startsOn: 1 }, at)).toEqual(new Date('2026-11-30T00:00:00Z'))
    expect(periodStart({ kind: 'week', startsOn: 6 }, at)).toEqual(new Date('2026-12-05T00:00:00Z'))
    expect(periodStart({ kind: 'week', startsOn: 0 }, at)).toEqual(new Date('2026-11-29T00:00:00Z'))
    expect(periodStart({ kind: 'month' }, at)).toEqual(new Date('2026-12-01T00:00:00Z'))
  })
})

describe('daily wake-ups of an agent', () => {
  test('stop at Wica’s default limit and start again the next UTC day', async () => {
    const { quotas, close } = await open()
    const counts = []
    for (let i = 0; i < 4; i++) {
      const taken = await quotas.takeWake(adaAgent, now)
      counts.push(taken.ok ? taken.value : taken.failure)
    }
    expect(counts).toEqual([1, 2, 3, { _tag: 'WakeLimitReached', path: adaAgent, limit: 3 }])
    expect(await quotas.takeWake(adaAgent, new Date('2026-12-06T00:00:00Z'))).toEqual({
      ok: true,
      value: 1,
    })
    await close()
  })

  test('follow the agent’s own limit when it has one, zero included', async () => {
    const { quotas, close } = await open()
    await quotas.setWakeLimit(adaAgent, 1)
    expect((await quotas.takeWake(adaAgent, now)).ok).toBe(true)
    expect((await quotas.takeWake(adaAgent, now)).ok).toBe(false)
    await quotas.setWakeLimit(adaAgent, 0)
    const blocked = quotaPath({ personId: 'ada', agentId: 'a2' })
    await quotas.setWakeLimit(blocked, 0)
    expect(await quotas.takeWake(blocked, now)).toEqual({
      ok: false,
      failure: { _tag: 'WakeLimitReached', path: blocked, limit: 0 },
    })
    expect(await quotas.setWakeLimit(blocked, -1)).toEqual({
      ok: false,
      failure: { _tag: 'InvalidWakeLimit', daily: -1 },
    })
    await close()
  })
})

const request: ModelRequest = {
  conversationId: 'c1',
  instructions: '',
  tools: [],
  view: [],
  toolSearch: false,
}
const events: ModelEvent[] = [
  { type: 'text_delta', text: 'Hi' },
  { type: 'usage', usage: { input: 1_000_000, output: 500_000, cacheRead: 0, cacheWrite: 0 } },
]
const fakeModel = () => {
  const model = {
    calls: 0,
    contextSize: 1000,
    reasoningLevels: [],
    stream: () => {
      model.calls++
      return Stream.fromIterable(events)
    },
  }
  return model
}
const guarded = (model: ModelPort, quotas: Quotas, unrecorded: unknown[] = []) =>
  quotaModel(model, {
    quotas,
    pathOf: async () => ok(adaAgent),
    cost: tokenCost({ input: 2, output: 10, cacheRead: 0, cacheWrite: 0 }),
    now: () => now,
    unrecorded: (failure) => unrecorded.push(failure),
  })
const run = (model: ModelPort) => Effect.runPromise(Stream.runCollect(model.stream(request)))
const failure = (model: ModelPort) =>
  Effect.runPromise(Effect.flip(Stream.runCollect(model.stream(request))))

describe('the model the harness receives', () => {
  test('passes the response through and records its cost at every level', async () => {
    const { quotas, close } = await open()
    expect(await run(guarded(fakeModel(), quotas))).toEqual(events)
    // 1M input tokens at 2 and 0.5M output tokens at 10.
    const room = await quotas.check(adaAgent, now)
    expect(room.ok && room.value.map((r) => r.used)).toEqual([7, 7, 7, 7])
    await close()
  })

  test('refuses a call without room before it reaches the model', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(ada, { kind: 'amount', amount: 7 })
    const model = fakeModel()
    await run(guarded(model, quotas))
    const refused = await failure(guarded(model, quotas))
    expect(refused).toMatchObject({ _tag: 'ModelFailed', code: 'quota_exceeded', retryable: false })
    expect(model.calls).toBe(1)
    await close()
  })

  test('refuses a call, to try later, when the node that pays cannot be found', async () => {
    const { quotas, close } = await open()
    const model = fakeModel()
    const lost = quotaModel(model, {
      quotas,
      pathOf: async () => fail({ _tag: 'StorageUnavailable', cause: 'down' }),
      cost: tokenCost({ input: 2, output: 10, cacheRead: 0, cacheWrite: 0 }),
      now: () => now,
      unrecorded: () => {},
    })
    expect(await failure(lost)).toMatchObject({ code: 'quota_unavailable', retryable: true })
    expect(model.calls).toBe(0)
    await close()
  })

  test('still passes a response whose cost could not be recorded, and reports that cost', async () => {
    const { quotas, close } = await open()
    const failing: Quotas = {
      ...quotas,
      record: async () => ({ ok: false, failure: { _tag: 'StorageUnavailable', cause: 'gone' } }),
    }
    const unrecorded: unknown[] = []
    expect(await run(guarded(fakeModel(), failing, unrecorded))).toEqual(events)
    expect(unrecorded).toEqual([{ _tag: 'StorageUnavailable', cause: 'gone' }])
    await close()
  })

  test('refuses a call when the quotas cannot be read', async () => {
    const { quotas, close } = await open()
    await close()
    const model = fakeModel()
    const refused = await failure(guarded(model, quotas))
    expect(refused).toMatchObject({
      _tag: 'ModelFailed',
      code: 'quota_unavailable',
      retryable: true,
    })
    expect(model.calls).toBe(0)
  })
})

test('the cost of a response follows the reasoning level it was asked at', () => {
  const cost = tokenCost({
    input: 1,
    output: 1,
    cacheRead: 1,
    cacheWrite: 1,
    reasoning: { high: 3 },
  })
  const usage = { input: 250_000, output: 250_000, cacheRead: 250_000, cacheWrite: 250_000 }
  const base = { conversationId: 'c', instructions: '', tools: [], view: [], toolSearch: false }
  expect(cost(usage, base)).toBe(1)
  expect(cost(usage, { ...base, reasoning: 'high' })).toBe(3)
  expect(cost(usage, { ...base, reasoning: 'low' })).toBe(1)
})

test('an agent whose maker cannot be read has no budget path, rather than its own', async () => {
  const sub = {
    id: 's1',
    owner: 'ada',
    madeBy: 'a1',
    place: null,
    organizationId: null,
  } as unknown as Conversation
  const flaky = {
    conversation: async () => fail({ _tag: 'StorageUnavailable', cause: 'down' }),
  } as unknown as AgentStore
  expect(await budgetPath(flaky, sub)).toMatchObject({ ok: false })
})
