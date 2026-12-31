// The ledger of spending, whatever the database (ADR 0088). A call takes its place with one statement
// that writes only if there is room, because one of the databases has no transaction. The other one
// lets two statements look at the same instant, so there they take turns for each payer.

import { type SQL, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../result.ts'
import type { Owner } from '../../secrets/port.ts'
import { type PostgresDatabase, rowsFrom, type SqliteDatabase } from '../../storage.ts'
import {
  HELD_MS,
  type Scope,
  type SpendingStore,
  type SpendingSum,
  type StorageUnavailable,
  type Taken,
} from '../port.ts'

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, StorageUnavailable>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

const paidBy = (payer: Owner): SQL =>
  payer.kind === 'person'
    ? sql`payer_person_id = ${payer.personId}`
    : payer.kind === 'organization'
      ? sql`payer_organization_id = ${payer.organizationId}`
      : sql`payer_person_id is null and payer_organization_id is null`

/** Sums are read by day, so a day is one branch of a `case` only where the clocks change. */
type Stretch = { readonly from: number; readonly first: number }
const DAY = 86_400_000

/** The runs of days of 24 hours, each with where it starts and the number of its first day. */
export function stretches(starts: readonly number[]): readonly Stretch[] {
  const runs: Stretch[] = []
  for (const [i, from] of starts.slice(0, -1).entries()) {
    const before = starts[i - 1]
    if (before === undefined || from - before !== DAY) runs.push({ from, first: i })
  }
  return runs
}

const word = (value: string | null): SQL => sql`cast(${value} as text)`

/** A row that is there, or nothing: what a call was for may be erased while it is made. */
const there = (table: SQL, id: string | null): SQL =>
  sql`(select id from ${table} where id = ${word(id)})`

export function spendingStore(db: PostgresDatabase | SqliteDatabase): SpendingStore {
  const lite = 'run' in db
  const time = (at: Date): SQL =>
    lite ? sql`${at.getTime()}` : sql`cast(${at.toISOString()} as timestamptz)`
  /** A driver may bind a number as a real one, whose division would not be whole. */
  const whole = (value: number): SQL => sql`cast(${value} as ${lite ? sql`integer` : sql`bigint`})`
  const ms = lite ? sql`at` : sql`cast(floor(extract(epoch from at) * 1000) as bigint)`

  const among = ({ payer, personId, budgetId, bankId }: Scope, since?: Date): SQL => {
    const conditions = [
      ...(payer === undefined ? [] : [paidBy(payer)]),
      ...(personId === undefined ? [] : [sql`person_id = ${personId}`]),
      ...(budgetId === undefined ? [] : [sql`budget_id = ${budgetId}`]),
      ...(bankId === undefined ? [] : [sql`bank_id = ${bankId}`]),
      ...(since === undefined ? [] : [sql`at >= ${time(since)}`]),
    ]
    return conditions.length === 0 ? sql`true` : sql.join(conditions, sql` and `)
  }
  const sum = (scope: Scope, since?: Date): SQL =>
    sql`(select coalesce(sum(amount), 0) from spendings where ${among(scope, since)})`

  /** What the bank still has for the person, as conditions on an amount. */
  const inBank = (bankId: string, personId: string | null, amount: SQL): SQL =>
    sql`exists (select 1 from banks where banks.id = ${bankId}
      and ${sum({ bankId })} + ${amount} <= banks.amount
      and (banks.per_person is null or ${
        personId === null ? sql`0` : sum({ bankId, personId })
      } + ${amount} <= banks.per_person + coalesce((select extra from bank_people
        where bank_people.bank_id = banks.id and bank_people.person_id = ${word(personId)}), 0)))`

  return {
    async hold(held, guards) {
      const amount = whole(held.amount)
      const room = [
        ...guards.map(
          ({ scope, since, limit }) => sql`${sum(scope, since)} + ${amount} <= ${whole(limit)}`,
        ),
        ...(held.bankId === null ? [] : [inBank(held.bankId, held.personId, amount)]),
      ]
      const { payer } = held
      const insert = sql`insert into spendings (id, at, payer_person_id, payer_organization_id, person_id,
          asked_by, room_id, budget_id, used_for, bank_id, provider, model, kind, amount,
          input, output, cache_read, cache_write, state)
        select ${word(held.id)}, ${time(held.at)},
          ${word(payer.kind === 'person' ? payer.personId : null)},
          ${word(payer.kind === 'organization' ? payer.organizationId : null)},
          ${there(sql`people`, held.personId)}, ${there(sql`people`, held.askedBy)},
          ${there(sql`rooms`, held.roomId)}, ${there(sql`rooms`, held.budgetId)},
          ${word(held.usedFor)}, ${word(held.bankId)}, ${word(held.provider)}, ${word(held.model)},
          ${word(held.kind)}, ${amount}, 0, 0, 0, 0, 'held'
        ${room.length === 0 ? sql`where true` : sql`where ${sql.join(room, sql` and `)}`}
        returning id`
      const written = await attempt(async () => {
        if (lite || room.length === 0) return rowsFrom(db, insert)
        const key = payer.kind === 'person' ? payer.personId : JSON.stringify(payer)
        return db.transaction(async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`spending:${key}`}, 0))`,
          )
          return rowsFrom(tx, insert)
        })
      })
      if (!written.ok) return written
      return written.value.length > 0 ? ok(undefined) : fail({ _tag: 'NoRoom' })
    },
    settle: (id, { amount, tokens, seconds = 0, characters = 0, estimate }) =>
      attempt(async () => {
        await rowsFrom(
          db,
          sql`update spendings set amount = ${whole(amount)}, input = ${tokens.input},
              output = ${tokens.output}, cache_read = ${tokens.cacheRead},
              cache_write = ${tokens.cacheWrite}, seconds = ${seconds},
              characters = ${characters}, state = ${estimate ? 'estimate' : 'settled'}
            where id = ${id} and state = 'held' returning id`,
        )
      }),
    release: (id) =>
      attempt(async () => {
        await rowsFrom(
          db,
          sql`delete from spendings where id = ${id} and state = 'held' returning id`,
        )
      }),
    underWay: (payer) =>
      attempt(async () => {
        const rows = await rowsFrom<{ person_id: string }>(
          db,
          sql`select distinct person_id from spendings
            where ${paidBy(payer)} and state = 'held' and person_id is not null order by person_id`,
        )
        return rows.map((row) => row.person_id)
      }),
    taken: (scopes, now) =>
      attempt(async () => {
        const found: Taken[] = []
        const begun = time(new Date(now.getTime() - HELD_MS))
        for (const { scope, since } of scopes) {
          const [row] = await rowsFrom<{ total: number | string; held: number | string }>(
            db,
            sql`select coalesce(sum(amount), 0) as total,
                coalesce(sum(case when state = 'held' and at >= ${begun} then amount else 0 end), 0) as held
              from spendings where ${among(scope, since)}`,
          )
          const held = Number(row?.held ?? 0)
          found.push({ spent: Number(row?.total ?? 0) - held, held })
        }
        return found
      }),
    sums: (scope, days, now) =>
      attempt(async () => {
        const starts = days.map((it) => it.getTime())
        const [first, last] = [starts[0], starts.at(-1)]
        if (first === undefined || last === undefined || first === last) return []
        // The latest stretch that begins before the row is the one it is in.
        const cases = stretches(starts)
          .toReversed()
          .map(
            ({ from, first: number }) =>
              sql`when ${ms} >= ${whole(from)} then ${whole(number)} + (${ms} - ${whole(from)}) / ${whole(DAY)}`,
          )
        const rows = await rowsFrom<Readonly<Record<string, number | string | null>>>(
          db,
          sql`select provider, model, kind, used_for, person_id, room_id, day,
              sum(amount) as amount, count(*) as calls, sum(estimated) as estimates,
              sum(input) as input, sum(output) as output,
              sum(cache_read) as cache_read, sum(cache_write) as cache_write,
              sum(seconds) as seconds, sum(characters) as characters
            from (select *, case ${sql.join(cases, sql` `)} end as day,
                case when state = 'settled' then 0 else 1 end as estimated
              from spendings where ${among(scope)} and at >= ${time(new Date(first))} and at < ${time(new Date(last))}
                and (state <> 'held' or at < ${time(new Date(now.getTime() - HELD_MS))})) as rows_of_days
            group by provider, model, kind, used_for, person_id, room_id, day
            order by day, provider, model, kind, used_for, person_id, room_id`,
        )
        return rows.map(
          (row) =>
            ({
              provider: row.provider,
              model: row.model,
              kind: row.kind,
              usedFor: row.used_for,
              personId: row.person_id,
              roomId: row.room_id,
              day: Number(row.day),
              amount: Number(row.amount),
              calls: Number(row.calls),
              estimates: Number(row.estimates),
              input: Number(row.input),
              output: Number(row.output),
              cacheRead: Number(row.cache_read),
              cacheWrite: Number(row.cache_write),
              seconds: Number(row.seconds),
              characters: Number(row.characters),
            }) as SpendingSum,
        )
      }),
    earlier: ({ payer, personId }) =>
      attempt(async () => {
        const [row] = await rowsFrom<{ total: number | string | null }>(
          db,
          sql`select sum(amount) as total from quota_usage where agent_id is null
            and coalesce(organization_id, '') = ${payer?.kind === 'organization' ? payer.organizationId : ''}
            and coalesce(person_id, '') = ${personId ?? ''}`,
        )
        return row?.total == null ? null : Number(row.total)
      }),
  }
}
