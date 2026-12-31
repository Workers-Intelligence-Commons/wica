// Has many calls take their place on an almost empty bank at the same instant, each on a connection of
// its own, on the Postgres of the suite (ADR 0088, 0089). The database of the unit tests holds one
// connection, so only here do two calls really look at the bank together. It works in a database it
// makes, and prints one line, or fails.
//
//   bun packages/core/test/spending/at-once.ts postgresql://…

import { SQL } from 'bun'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sql'
import { migrate } from 'drizzle-orm/bun-sql/migrator'
import { fileURLToPath } from 'node:url'
import { spendingStore } from '../../src/spending/adapters/store.ts'
import type { PostgresDatabase } from '../../src/storage.ts'

const ROUNDS = 25
const AT_ONCE = 24
const NAME = 'at_once'

const address = new URL(process.argv[2] ?? '')
const main = new SQL(address.href, { max: 1 })
await main.unsafe(`create database ${NAME}`)
address.pathname = `/${NAME}`
const client = new SQL(address.href, { max: AT_ONCE })
try {
  const db = drizzle({ client })
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../migrations/postgres', import.meta.url)),
  })
  const store = spendingStore(db as unknown as PostgresDatabase)
  await db.execute(sql`insert into people (id, name, created_at) values ('ada', 'Ada', now())`)
  // Every connection is open before the calls, so that they leave together.
  await Promise.all(Array.from({ length: AT_ONCE }, () => client`select pg_sleep(0.2)`))
  const spend = (
    change: { readonly bankId: string | null; readonly provider: string },
    limit?: number,
  ) =>
    store.hold(
      {
        id: crypto.randomUUID(),
        at: new Date(),
        payer: { kind: 'person', personId: 'ada' },
        personId: 'ada',
        askedBy: 'ada',
        roomId: null,
        budgetId: null,
        usedFor: 'question',
        model: `${change.provider}/any`,
        kind: 'amount',
        amount: 30,
        ...change,
      },
      limit === undefined ? [] : [{ scope: { payer: { kind: 'person', personId: 'ada' } }, limit }],
    )
  const check = async (what: string, calls: () => ReturnType<typeof spend>) => {
    const all = await Promise.all(Array.from({ length: AT_ONCE }, calls))
    const broken = all.find((it) => !it.ok && it.failure._tag !== 'NoRoom')
    if (broken) throw new Error(`${what}: ${Bun.inspect(broken)}`)
    const passed = all.filter(({ ok }) => ok).length
    if (passed !== 3) throw new Error(`${what}: ${passed} calls passed where 3 have room`)
  }
  for (let round = 0; round < ROUNDS; round++) {
    const id = `bank${round}`
    await db.execute(sql`insert into rooms (id, person_id) values (${id}, 'ada')`)
    await db.execute(sql`insert into banks (id, person_id, name, provider, amount, per_person, step, created_at)
      values (${id}, 'ada', 'Friends', 'openai', 100, null, 100, now())`)
    await check(`bank ${round}`, () => spend({ bankId: id, provider: 'openai' }))
    const [{ total }] = (await client`select sum(amount)::int as total from spendings`) as [
      { total: number },
    ]
    await check(`limit ${round}`, () => spend({ bankId: null, provider: 'openai' }, total + 100))
  }
  console.log(
    `${ROUNDS} banks and ${ROUNDS} limits with room for 3 calls let 3 of ${AT_ONCE} pass, asked at the same instant`,
  )
} finally {
  await client.close()
  await main.unsafe(`drop database ${NAME} with (force)`)
  await main.close()
}
