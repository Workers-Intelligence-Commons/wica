// One month in which everything that can be spent was: whoever counts it finds the same amounts (ADR
// 0088), in the rows, on the page, on the meter, in the limits and in the bank.

import { afterEach, beforeAll, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import type { OwnSpendingView } from '@workers-intelligence-commons/wica-client/api'
import { monthOf } from '../../src/quotas/port.ts'
import type { Owner } from '../../src/secrets/port.ts'
import { NANO, type SpendingKind } from '../../src/spending/port.ts'
import { rowsFrom } from '../../src/storage.ts'
import {
  callsTool,
  HOUSE,
  PRICED,
  PRICED_COST,
  SEARCH,
  spendingWorlds,
  type SpendingWorld,
  WAYS,
  warmUp,
  WARM_UP_MS,
} from '../fixtures/spending-world.ts'

beforeAll(warmUp, WARM_UP_MS)

const ADA: Owner = { kind: 'person', personId: 'ada' }
const ACME: Owner = { kind: 'organization', organizationId: 'acme' }
const INSTANCE: Owner = { kind: 'instance' }

let t: SpendingWorld
afterEach(() => t.close())

const ok = async (person: string, method: string, path: string, body?: unknown) => {
  const answer = await t.as(person, method, path, body)
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`)
  return answer.body as never
}
const sum = (all: readonly { readonly spent: number }[]) =>
  Math.round(all.reduce((total, it) => total + it.spent * NANO, 0)) / NANO

/** What the rows of the ledger themselves add up to, read apart from everything Wica computes. */
async function rows(where: ReturnType<typeof sql>, kind: SpendingKind = 'amount') {
  const [row] = await rowsFrom<{ amount: number | string; calls: number | string }>(
    t.db,
    sql`select coalesce(sum(amount), 0) as amount, count(*) as calls from spendings
      where kind = ${kind} and ${where}`,
  )
  return { spent: Number(row!.amount) / NANO, calls: Number(row!.calls) }
}
async function limits(payer: Owner, personId?: string) {
  const scope = { payer, ...(personId === undefined ? {} : { personId }) }
  const found = await t.ports.spending.taken([{ scope, since: monthOf(new Date()) }], new Date())
  if (!found.ok) throw new Error('unread')
  return found.value[0]!.spent / NANO
}

for (const [name, world] of Object.entries(spendingWorlds))
  test(`${name}: the rows, the page, the meter, the limits and the bank give the same amounts`, async () => {
    t = await world({
      settings: {
        providers: { ...WAYS, ways: [...WAYS.ways, 'opencode-go'] },
        model: { baseUrl: HOUSE, model: 'house', prices: null } as never,
        search: { baseUrl: SEARCH, model: 'meaning', price: 0.1 },
      },
    })
    const say = async (person: string, to: string, model?: string) => {
      await ok(person, 'POST', `/api/conversations/${to}/messages`, {
        text: 'Hello.',
        ...(model === undefined ? {} : { model }),
      })
      await t.settle()
    }
    const key = (owner: string, provider: string) =>
      ok('ada', 'PUT', `/api/models/access/${owner}/${provider}/key`, { key: 'sk-of-ada' })
    await key('person', 'openai')
    await key('person', 'opencode-go')
    await key('organizations/acme', 'openai')

    // Her own key, with a search by meaning on the way.
    const asked = t.net.calls.length
    t.net.answer = () =>
      t.net.calls.filter(({ url }) => !url.endsWith('/embeddings')).length === asked + 1
        ? callsTool('search_history', { query: 'tea' })
        : undefined
    await say('ada', t.agent, PRICED)
    // A subscription, then a model whose price nobody gave.
    await say('ada', t.agent, 'opencode-go/gpt-6-luna')
    await say('ada', t.agent, 'wica/house')
    // A reply cut in the middle, of which nobody says the cost.
    t.net.answer = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"response.output_text.delta","delta":"Once upon a time"}\n\n',
              ),
            )
            controller.close()
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    const cut = ((await ok('ada', 'POST', '/api/agents', { name: 'Cut' })) as { id: string }).id
    await say('ada', cut, PRICED)
    delete t.net.answer
    // The key of the organization, for a member.
    const theirs: { id: string } = await ok('bob', 'POST', '/api/agents', {
      name: 'Works',
      organizationId: 'acme',
    })
    await say('bob', theirs.id, PRICED)
    // A bank of hers, from which Bob spends.
    const bank: { id: string } = await ok('ada', 'POST', '/api/banks', {
      name: 'Friends',
      provider: 'openai',
      amount: 5,
    })
    await t.ports.access.give('bank', bank.id, {
      to: { kind: 'person', personId: 'bob' },
      level: 'use',
      givenBy: 'ada',
      givenAt: new Date(),
    })
    const his: { id: string } = await ok('bob', 'POST', '/api/agents', { name: 'Mine' })
    await ok('bob', 'PUT', `/api/banks/payers/${his.id}`, { bank: bank.id })
    await say('bob', his.id)

    const views: readonly [string, string, Owner, ReturnType<typeof sql>][] = [
      ['ada', '', ADA, sql`payer_person_id = 'ada'`],
      ['ada', '?organization=acme', ACME, sql`payer_organization_id = 'acme'`],
      [
        'ada',
        '?owner=instance',
        INSTANCE,
        sql`payer_person_id is null and payer_organization_id is null`,
      ],
    ]
    for (const [person, query, payer, where] of views) {
      const page: OwnSpendingView = await ok(person, 'GET', `/api/me/spending${query}`)
      const { spent } = await rows(where)
      expect([query, spent > 0]).toEqual([query, true])
      expect([query, page.spent]).toEqual([query, spent])
      expect([query, sum(page.keys)]).toEqual([query, spent])
      for (const it of page.keys) {
        expect(sum(it.models)).toBe(it.spent)
        expect(sum(it.days)).toBe(it.spent)
        if (it.uses.length > 0) expect(sum(it.uses)).toBe(it.spent)
        if (it.people.length > 0) expect(sum(it.people)).toBe(it.spent)
      }
      expect([query, await limits(payer)]).toEqual([query, spent])
    }

    const own: OwnSpendingView = await ok('ada', 'GET', '/api/me/spending')
    // Two replies and the end of the first one, the estimate of the one cut, and what Bob spent.
    const cuts = await rows(sql`payer_person_id = 'ada' and state = 'estimate'`)
    expect(cuts.calls).toBe(1)
    expect(own.spent).toBeCloseTo(3 * PRICED_COST + cuts.spent, 9)
    expect(own.keys.find(({ subscription }) => subscription)).toMatchObject({
      id: 'opencode-go:subscription',
      spent: 0,
      calls: 1,
    })
    const everyone: OwnSpendingView = await ok('ada', 'GET', '/api/me/spending?owner=instance')
    expect(everyone.unknown).toBe((await rows(sql`payer_person_id is null`, 'unknown')).calls)
    expect(everyone.keys.map(({ id }) => id).toSorted()).toEqual(['search', 'wica'])

    // The bank, which its owner pays, and the limits of the organization and of the instance.
    const lent = await rows(sql`bank_id = ${bank.id}`)
    expect(await ok('ada', 'GET', `/api/banks/${bank.id}`)).toMatchObject({
      spent: lent.spent,
      left: 5 - lent.spent,
      spenders: [{ person: 'bob', spent: lent.spent }],
    })
    expect(await ok('ada', 'GET', '/api/admin/organizations/acme/limits')).toMatchObject({
      organization: { spent: await limits(ACME) },
    })
    expect(await ok('ada', 'GET', '/api/admin/instance/limits')).toMatchObject({
      instance: { spent: await limits(INSTANCE) },
    })
    // Bob paid nothing, and finds what he used of the organization alone.
    expect(await ok('bob', 'GET', '/api/me/spending')).toMatchObject({ spent: 0, keys: [] })
    expect(await ok('bob', 'GET', '/api/me/spending?organization=acme')).toMatchObject({
      spent: await limits(ACME, 'bob'),
    })
  })
