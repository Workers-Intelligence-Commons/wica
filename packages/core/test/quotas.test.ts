import { describe, expect, test } from 'bun:test'
import { sqliteQuotaStore } from '../src/quotas/adapters/sqlite/store.ts'
import { quotaStoreConformance } from '../src/quotas/conformance.ts'
import { type QuotaPath, quotaPath, type Quotas } from '../src/quotas/port.ts'
import { createQuotas } from '../src/quotas/quotas.ts'
import { budgetPath } from '../src/agents/runner.ts'
import type { AgentStore, Conversation } from '../src/agents/port.ts'
import { fail } from '../src/result.ts'
import { knowing } from '../src/known-rows.ts'
import { databases } from './storage.ts'

quotaStoreConformance(databases)

const KNOWN = {
  people: ['ada', 'bob', 'solo'],
  organizations: ['acme'],
  rooms: { a1: 'ada', a2: 'ada' },
}

const now = new Date('2026-12-05T10:00:00Z')

async function open(
  options = { dailyWakes: () => 3 },
): Promise<{ quotas: Quotas; close: () => Promise<void> }> {
  const { db, close } = await databases.sqlite()
  return { quotas: createQuotas(sqliteQuotaStore(await knowing(db, KNOWN)), options), close }
}

const ada = quotaPath({ organizationId: 'acme', personId: 'ada' })
const bob = quotaPath({ organizationId: 'acme', personId: 'bob' })
const adaAgent = quotaPath({ organizationId: 'acme', personId: 'ada', agentId: 'a1' })
const acme = [{ kind: 'organization', id: 'acme' }] as const

const limitsAt = async (quotas: Quotas, ...paths: QuotaPath[]) => {
  const found = await quotas.limits(paths)
  return found.ok ? found.value.map(({ limit }) => limit) : found.failure
}

const tag = async (p: Promise<{ ok: boolean; failure?: { _tag: string } }>) =>
  (await p).failure?._tag

describe('hierarchical caps', () => {
  test('gives each node its cap, and its limit once the levels above it count', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(acme, { kind: 'amount', amount: 100 })
    await quotas.setCap(ada, { kind: 'share', share: 0.25 })
    expect(await quotas.limits([acme, ada, bob, []])).toEqual({
      ok: true,
      value: [
        { path: acme, cap: { kind: 'amount', amount: 100 }, limit: 100 },
        { path: ada, cap: { kind: 'share', share: 0.25 }, limit: 25 },
        { path: bob, cap: null, limit: 100 },
        { path: [], cap: null, limit: null },
      ],
    })
    expect(await tag(quotas.limits([[{ kind: 'person', id: '' }]]))).toBe('InvalidPath')
    await close()
  })

  test('a person’s limit is never above their organization’s, and a Wicamarade, paid by its own person, has its own', async () => {
    const { quotas, close } = await open()
    await quotas.setCap(ada, { kind: 'share', share: 0.5 })
    await quotas.setCap(acme, { kind: 'amount', amount: 10 })
    await quotas.setCap(adaAgent, { kind: 'amount', amount: 50 })
    expect(await limitsAt(quotas, [], acme, ada, adaAgent)).toEqual([null, 10, 5, 50])
    await quotas.setCap(acme, null)
    expect(await limitsAt(quotas, [], acme, ada, adaAgent)).toEqual([null, null, null, 50])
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
    expect(await tag(quotas.limits([[...adaAgent].toReversed()]))).toBe('InvalidPath')
    await close()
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
