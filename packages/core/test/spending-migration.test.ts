// A Wica of the code of ed7e34bd, whose last migration is 0058, opens once each spending has a row
// (ADR 0088) and a bank may pay (ADR 0089): it keeps all it held, what was shared stays paid as it
// was, and the totals of before are read, and count in no limit.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { postgresPorts } from '../src/platform/postgres.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import type { PostgresDatabase, SqliteDatabase } from '../src/storage.ts'
import { type Rows, upgraded } from './fixtures/older-wica.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

const at = Date.UTC(2026, 11, 1)
const node = { organization_id: null, person_id: null, agent_id: null }
const used = { ...node, period_start: at }
const model = (prices: object) =>
  JSON.stringify({ baseUrl: 'https://models.example/v1', model: 'house', prices })
const EACH_ONE = { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 }

const held = (prices: object): Rows => ({
  people: [
    { id: 'ada', name: 'Ada', created_at: at },
    { id: 'bob', name: 'Bob', created_at: at + 1 },
  ],
  organizations: [{ id: 'acme', name: 'Acme', created_at: at }],
  rooms: [{ id: 'garden', person_id: 'ada' }],
  quota_usage: [
    { ...used, amount: 7.5 },
    { ...used, organization_id: 'acme', amount: 3 },
    { ...used, person_id: 'ada', amount: 4.25 },
    { ...used, person_id: 'ada', agent_id: 'garden', amount: 4.25 },
    { ...used, person_id: 'ada', period_start: Date.UTC(2026, 10, 1), amount: 2 },
  ],
  quota_caps: [{ ...node, person_id: 'ada', kind: 'amount', value: 5 }],
  links: [
    {
      id: 'link',
      token: 'token',
      room_id: 'garden',
      kind: 'agent',
      level: 'use',
      made_by: 'ada',
      from_access: 0,
      created_at: at,
    },
  ],
  agent_access: [
    {
      agent_id: 'garden',
      person_id: 'bob',
      level: 'use',
      given_by: 'ada',
      given_at: at,
      from_access: 0,
    },
  ],
  settings: [{ name: 'model', value: model(prices), version: 'one' }],
})

for (const [dialect, open] of Object.entries(upgraded))
  test(`a Wica of before opens on ${dialect} with all it held, and its totals`, async () => {
    const HELD = held(EACH_ONE)
    const { db, query, close } = await open(HELD, 58)
    for (const [table, rows] of Object.entries(HELD))
      expect([table, (await query(`SELECT * FROM "${table}"`)).length]).toEqual([
        table,
        rows.length,
      ])
    const ports =
      dialect === 'postgres'
        ? postgresPorts(db as PostgresDatabase)
        : sqlitePorts(db as SqliteDatabase)
    const ada = { kind: 'person', personId: 'ada' } as const
    expect(await ports.spending.earlier({ personId: 'ada' })).toEqual({ ok: true, value: 6.25 })
    expect(
      await ports.spending.earlier({ payer: { kind: 'organization', organizationId: 'acme' } }),
    ).toEqual({ ok: true, value: 3 })
    expect(await ports.spending.earlier({ personId: 'bob' })).toEqual({ ok: true, value: null })
    expect(
      await ports.spending.taken(
        [
          { scope: { payer: ada }, since: new Date(at) },
          { scope: { payer: { kind: 'instance' } }, since: new Date(at) },
        ],
        new Date(at),
      ),
    ).toEqual({
      ok: true,
      value: [
        { spent: 0, held: 0 },
        { spent: 0, held: 0 },
      ],
    })
    // Its owner still pays for what they had shared, and no bank does.
    const given = await ports.access.of('agent', 'garden')
    expect(given.ok && given.value.map(({ to, paidBy }) => [to, paidBy])).toEqual([
      [{ kind: 'person', personId: 'bob' }, undefined],
    ])
    const links = await ports.links.of(['garden'])
    expect(links.ok && links.value.map(({ id, paidBy }) => [id, paidBy])).toEqual([
      ['link', undefined],
    ])
    expect(await ports.banks.payerOf('garden')).toEqual({ ok: true, value: null })
    // Nothing tells a dollar Wica wrote by itself from one an administrator chose: it stays.
    const [kept] = await query(`SELECT value FROM "settings" WHERE name = 'model'`)
    const setting = typeof kept!.value === 'string' ? JSON.parse(kept!.value) : kept!.value
    expect(setting).toEqual(JSON.parse(model(EACH_ONE)))
    await close()
  })

for (const [dialect, open] of Object.entries(upgraded))
  test(`prices an administrator gave stay as they are on ${dialect}`, async () => {
    const prices = { ...EACH_ONE, output: 2 }
    const { query, close } = await open(held(prices), 58)
    const [kept] = await query(`SELECT value FROM "settings" WHERE name = 'model'`)
    const setting = typeof kept!.value === 'string' ? JSON.parse(kept!.value) : kept!.value
    expect(setting.prices).toEqual(prices)
    await close()
  })
