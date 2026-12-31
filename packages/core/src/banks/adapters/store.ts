// The banks, whatever the database (ADR 0089).

import { type SQL, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../result.ts'
import {
  chunks,
  listed,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import { HELD_MS } from '../../spending/port.ts'
import type { Bank, BankPerson, BankStore, CreditRequest, StorageUnavailable } from '../port.ts'

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, StorageUnavailable>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

type Moment = number | string | Date
type Row = {
  readonly id: string
  readonly person_id: string
  readonly name: string
  readonly provider: string
  readonly amount: number | string
  readonly per_person: number | string | null
  readonly step: number | string
  readonly created_at: Moment
}
const bankOf = (row: Row): Bank => ({
  id: row.id,
  personId: row.person_id,
  name: row.name,
  provider: row.provider,
  amount: Number(row.amount),
  perPerson: row.per_person === null ? null : Number(row.per_person),
  step: Number(row.step),
  createdAt: new Date(row.created_at),
})

type Asked = {
  readonly bank_id: string
  readonly person_id: string
  readonly room_id: string | null
  readonly asked_at: Moment
}
const requestOf = (row: Asked): CreditRequest => ({
  bankId: row.bank_id,
  personId: row.person_id,
  roomId: row.room_id,
  askedAt: new Date(row.asked_at),
})

export function bankStore(db: PostgresDatabase | SqliteDatabase): BankStore {
  const lite = 'run' in db
  const time = (at: Date) => (lite ? sql`${at.getTime()}` : sql`${at.toISOString()}`)
  const whole = (value: number | null): SQL =>
    sql`cast(${value} as ${lite ? sql`integer` : sql`bigint`})`
  /** Whether a call still holds its place: nothing is spent yet, and it may cost less. */
  const underWay = (now: Date): SQL =>
    sql`(state = 'held' and spendings.at >= ${time(new Date(now.getTime() - HELD_MS))})`
  const read = <R>(query: SQL) => rowsFrom<R>(db, query)
  const where = async (condition: SQL) =>
    (await read<Row>(sql`select * from banks where ${condition} order by created_at, id`)).map(
      bankOf,
    )
  const changed = async (query: SQL) => (await read(query)).length > 0

  return {
    make: (bank) =>
      attempt(async () => {
        await read(
          sql`insert into rooms (id, person_id) values (${bank.id}, ${bank.personId}) returning id`,
        )
        try {
          await read(
            sql`insert into banks (id, person_id, name, provider, amount, per_person, step, created_at)
              values (${bank.id}, ${bank.personId}, ${bank.name}, ${bank.provider},
                ${whole(bank.amount)}, ${whole(bank.perPerson)}, ${whole(bank.step)},
                ${time(bank.createdAt)}) returning id`,
          )
        } catch (cause) {
          await read(sql`delete from rooms where id = ${bank.id} returning id`)
          throw cause
        }
      }),
    get: (id) => attempt(async () => (await where(sql`id = ${id}`))[0] ?? null),
    among: (ids) =>
      attempt(async () => {
        const found: Bank[] = []
        for (const some of chunks([...new Set(ids)]))
          found.push(...(await where(sql`id in (${listed(some)})`)))
        return found
      }),
    of: (personId) => attempt(() => where(sql`person_id = ${personId}`)),
    change: (id, { name, perPerson }) =>
      attempt(() => {
        const set = [
          sql`id = id`,
          ...(name === undefined ? [] : [sql`name = ${name}`]),
          ...(perPerson === undefined ? [] : [sql`per_person = ${whole(perPerson)}`]),
        ]
        return changed(
          sql`update banks set ${sql.join(set, sql`, `)} where id = ${id} returning id`,
        )
      }),
    credit: (id, amount) =>
      attempt(() =>
        changed(
          sql`update banks set amount = amount + ${whole(amount)}, step = ${whole(amount)}
            where id = ${id} returning id`,
        ),
      ),
    // What names the room of a bank goes with it, the bank and its links included.
    remove: (id) =>
      attempt(() =>
        changed(
          sql`delete from rooms where id = ${id} and exists (select 1 from banks where banks.id = ${id}) returning id`,
        ),
      ),
    left: (id, personId, now) =>
      attempt(async () => {
        const [row] = await read<
          Row & {
            readonly spent: number | string
            readonly held: number | string
            readonly own: number | string
            readonly own_held: number | string
            readonly extra: number | string
          }
        >(
          sql`select banks.*,
              (select coalesce(sum(amount), 0) from spendings
                where bank_id = banks.id and not ${underWay(now)}) as spent,
              (select coalesce(sum(amount), 0) from spendings
                where bank_id = banks.id and ${underWay(now)}) as held,
              (select coalesce(sum(amount), 0) from spendings
                where bank_id = banks.id and person_id = ${personId ?? ''} and not ${underWay(now)}) as own,
              (select coalesce(sum(amount), 0) from spendings
                where bank_id = banks.id and person_id = ${personId ?? ''} and ${underWay(now)}) as own_held,
              coalesce((select extra from bank_people
                where bank_id = banks.id and person_id = ${personId ?? ''}), 0) as extra
            from banks where id = ${id}`,
        )
        if (row === undefined) return null
        const bank = bankOf(row)
        const left = Math.max(0, bank.amount - Number(row.spent))
        const allowed =
          bank.perPerson === null
            ? left
            : Math.max(0, bank.perPerson + Number(row.extra) - Number(row.own))
        return {
          bank,
          left,
          own: Math.min(left, allowed),
          spentByThem: Number(row.own),
          held: Number(row.held),
          heldByThem: Number(row.own_held),
        }
      }),
    people: (id, now) =>
      attempt(async () => {
        const spent = await read<{
          person_id: string | null
          spent: number | string
          calls: number | string
        }>(
          sql`select person_id, sum(amount) as spent, count(*) as calls from spendings
            where bank_id = ${id} and not ${underWay(now)} group by person_id`,
        )
        const known = await read<{
          person_id: string
          extra: number | string
          room_id: string | null
          asked_at: Moment | null
        }>(sql`select person_id, extra, room_id, asked_at from bank_people where bank_id = ${id}`)
        const all = new Set([...spent, ...known].map((it) => it.person_id))
        return [...all]
          .map((personId): BankPerson => {
            const took = spent.find((it) => it.person_id === personId)
            const has = known.find((it) => it.person_id === personId)
            return {
              personId,
              spent: Number(took?.spent ?? 0),
              calls: Number(took?.calls ?? 0),
              extra: Number(has?.extra ?? 0),
              askedAt: has?.asked_at == null ? null : new Date(has.asked_at),
              roomId: has?.room_id ?? null,
            }
          })
          .toSorted(
            (a, b) => b.spent - a.spent || ((a.personId ?? '') < (b.personId ?? '') ? -1 : 1),
          )
      }),
    handOver: (from, to) =>
      attempt(async () => {
        await read(
          sql`insert into bank_people (bank_id, person_id, extra)
            select bank_id, cast(${to} as text), extra from bank_people where person_id = ${from}
            on conflict (bank_id, person_id) do update set extra = bank_people.extra + excluded.extra
            returning bank_id`,
        )
        await read(sql`delete from bank_people where person_id = ${from} returning bank_id`)
        await read(
          sql`update spendings set person_id = ${to}
            where person_id = ${from} and bank_id is not null returning id`,
        )
      }),
    payerOf: (roomId) =>
      attempt(async () => {
        const [row] = await read<{ bank_id: string | null }>(
          sql`select bank_id from room_payers where room_id = ${roomId}`,
        )
        return row === undefined ? null : { bankId: row.bank_id }
      }),
    setPayer: (roomId, payer) =>
      attempt(async () => {
        await read(
          payer === null
            ? sql`delete from room_payers where room_id = ${roomId} returning room_id`
            : sql`insert into room_payers (room_id, bank_id) values (${roomId}, ${payer.bankId})
                on conflict (room_id) do update set bank_id = excluded.bank_id returning room_id`,
        )
      }),
    ask: ({ bankId, personId, roomId, askedAt }) =>
      attempt(async () => {
        await read(
          sql`insert into bank_people (bank_id, person_id) values (${bankId}, ${personId})
            on conflict do nothing returning bank_id`,
        )
        const first = await changed(
          sql`update bank_people set asked_at = ${time(askedAt)}
            where bank_id = ${bankId} and person_id = ${personId} and asked_at is null returning bank_id`,
        )
        await read(
          sql`update bank_people set room_id = (select id from rooms where id = ${roomId})
            where bank_id = ${bankId} and person_id = ${personId} returning bank_id`,
        )
        return first
      }),
    asking: (ownerId) =>
      attempt(async () =>
        (
          await read<Asked>(
            sql`select bank_id, person_id, room_id, asked_at from bank_people
              where asked_at is not null and bank_id in (select id from banks where person_id = ${ownerId})
              order by asked_at, bank_id, person_id`,
          )
        ).map(requestOf),
      ),
    answer: (id, personId, extra) =>
      attempt(async () => {
        const [asked] = await read<Asked>(
          sql`select bank_id, person_id, room_id, asked_at from bank_people
            where bank_id = ${id} and person_id = ${personId} and asked_at is not null`,
        )
        if (asked === undefined) return null
        // Only one of two answers given at once ends it, so its credit is given once.
        const ended = await changed(
          sql`update bank_people set asked_at = null, extra = extra + ${whole(extra)}
            where bank_id = ${id} and person_id = ${personId} and asked_at is not null returning bank_id`,
        )
        return ended ? requestOf(asked) : null
      }),
  }
}
