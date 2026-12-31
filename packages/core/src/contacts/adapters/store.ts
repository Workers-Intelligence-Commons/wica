// Who people are to each other, whatever the database (ADR 0085).

import { type SQL, sql } from 'drizzle-orm'
import type { AccessLevel } from '../../access-rows.ts'
import { GUEST_PROVIDER } from '../../auth/port.ts'
import { fail, ok, type Result } from '../../result.ts'
import {
  chunks,
  listed,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type { ContactsFailure, ContactStore } from '../port.ts'
import { keyOf } from '../usernames.ts'

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, ContactsFailure>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

const pair = (a: string, b: string) => sql`person_id = ${a} and other_id = ${b}`

export function contactStore(db: PostgresDatabase | SqliteDatabase): ContactStore {
  const lite = 'run' in db
  const rows = <R>(query: SQL) => rowsFrom<R>(db, query)
  const ids = async (query: SQL) => (await rows<{ id: string }>(query)).map((row) => row.id)
  const some = async (query: SQL) => (await rows(query)).length > 0
  const at = (date: Date) => (lite ? date.getTime() : date.toISOString())
  /** A moment beside selected columns, where Postgres does not guess its type. */
  const selected = (date: Date) => (lite ? sql`${at(date)}` : sql`cast(${at(date)} as timestamptz)`)

  const unknow = (a: string, b: string) =>
    some(sql`delete from contacts where (${pair(a, b)}) or (${pair(b, a)}) returning person_id`)
  const forgetRequests = (a: string, b: string) =>
    some(
      sql`delete from contact_requests
        where (from_id = ${a} and to_id = ${b}) or (from_id = ${b} and to_id = ${a}) returning from_id`,
    )

  return {
    take: (personId, username, when) =>
      attempt(async () => {
        // The one it looks like leads to them still, once this one has its place.
        await rows(
          sql`insert into former_usernames (username, key)
            select username, key from usernames
              where key = ${keyOf(username)} and person_id = ${personId} and username <> ${username}
            on conflict do nothing returning key`,
        )
        return some(
          sql`insert into usernames (key, username, person_id, taken_at)
            values (${keyOf(username)}, ${username}, ${personId}, ${at(when)})
            on conflict (key) do update set username = excluded.username, taken_at = excluded.taken_at
            where usernames.person_id = excluded.person_id returning key`,
        )
      }),
    usernames: (personIds) =>
      attempt(async () => {
        const found = new Map<string, string>()
        for (const chunk of chunks([...new Set(personIds)]))
          for (const row of await rows<{ person_id: string; username: string }>(
            sql`select person_id, username from usernames where person_id in (${listed(chunk)})
              order by taken_at, key`,
          ))
            found.set(row.person_id, row.username)
        return found
      }),
    whose: (username) =>
      attempt(async () => {
        const [row] = await rows<{ person_id: string }>(
          sql`select person_id from usernames where username = ${username} or key =
            (select key from former_usernames where former_usernames.username = ${username})`,
        )
        return row?.person_id ?? null
      }),
    nameless: (limit) =>
      attempt(() =>
        rows<{ id: string; name: string }>(
          sql`select id, name from people
            where not exists (select 1 from usernames where usernames.person_id = people.id)
              and (not exists (select 1 from identities i
                  where i.person_id = people.id and i.provider = ${GUEST_PROVIDER})
                or exists (select 1 from identities i
                  where i.person_id = people.id and i.provider <> ${GUEST_PROVIDER}))
            order by created_at, id limit ${limit}`,
        ),
      ),

    between: (a, b) =>
      attempt(async () => {
        const found = await rows<{ relation: string }>(
          sql`select 'contact' as relation from contacts where ${pair(a, b)}
            union all select 'asked' from contact_requests
              where from_id = ${a} and to_id = ${b} and withdrawn_at is null
            union all select 'asks' from contact_requests
              where from_id = ${b} and to_id = ${a} and refused_at is null
            union all select 'blocked' from blocks where person_id = ${a} and blocked_id = ${b}
            union all select 'blocks' from blocks where person_id = ${b} and blocked_id = ${a}`,
        )
        const all = new Set(found.map((it) => it.relation))
        return {
          contact: all.has('contact'),
          asked: all.has('asked'),
          asks: all.has('asks'),
          blocked: all.has('blocked'),
          blocks: all.has('blocks'),
        }
      }),
    circle: (personId) =>
      attempt(async () => {
        const [contacts, asked, asks, blocked] = await Promise.all([
          ids(
            sql`select other_id as id from contacts where person_id = ${personId} order by since, other_id`,
          ),
          ids(sql`select to_id as id from contact_requests
              where from_id = ${personId} and withdrawn_at is null order by asked_at, to_id`),
          ids(
            sql`select from_id as id from contact_requests
              where to_id = ${personId} and refused_at is null order by asked_at, from_id`,
          ),
          ids(
            sql`select blocked_id as id from blocks where person_id = ${personId} order by since, blocked_id`,
          ),
        ])
        return { contacts, asked, asks, blocked }
      }),
    ask: (from, to, when, again, share) =>
      attempt(async () => {
        await rows(
          sql`insert into contact_requests (from_id, to_id, asked_at)
            values (${from}, ${to}, ${at(when)})
            on conflict (from_id, to_id) do update set withdrawn_at = null,
              refused_at = case when contact_requests.refused_at < ${selected(again)} then null
                else contact_requests.refused_at end
            returning from_id`,
        )
        if (share !== undefined)
          await rows(
            sql`insert into contact_request_shares (from_id, to_id, room_id, level, by_bank, bank_id)
              values (${from}, ${to}, ${share.roomId}, ${share.level},
                ${lite ? Number(share.paidBy !== undefined) : share.paidBy !== undefined},
                ${share.paidBy?.bankId ?? null})
              on conflict (from_id, to_id, room_id) do update set level = excluded.level,
                by_bank = excluded.by_bank, bank_id = excluded.bank_id
              returning from_id`,
          )
      }),
    accept: (personId, otherId, when) =>
      attempt(async () => {
        const asked = await some(
          sql`select 1 as relation from contact_requests
            where from_id = ${otherId} and to_id = ${personId} and withdrawn_at is null`,
        )
        if (!asked) return null
        const shares = await rows<{
          room_id: string
          level: AccessLevel
          by_bank: boolean | number
          bank_id: string | null
        }>(
          sql`select room_id, level, by_bank, bank_id from contact_request_shares
            where from_id = ${otherId} and to_id = ${personId} order by room_id`,
        )
        // One statement, and while the request is there: nobody becomes the contact of someone who
        // took it back or was blocked meanwhile.
        const made = await some(
          sql`insert into contacts (person_id, other_id, since)
            select from_id, to_id, ${selected(when)} from contact_requests
              where from_id = ${otherId} and to_id = ${personId} and withdrawn_at is null
            union all select to_id, from_id, ${selected(when)} from contact_requests
              where from_id = ${otherId} and to_id = ${personId} and withdrawn_at is null
            on conflict do nothing returning person_id`,
        )
        await forgetRequests(personId, otherId)
        return made
          ? shares.map((it) => ({
              roomId: it.room_id,
              level: it.level,
              ...(it.by_bank ? { paidBy: { bankId: it.bank_id } } : {}),
            }))
          : null
      }),
    refuse: (personId, otherId, when) =>
      attempt(() =>
        some(
          sql`update contact_requests set refused_at = ${at(when)}
            where from_id = ${otherId} and to_id = ${personId} and refused_at is null returning from_id`,
        ),
      ),
    withdraw: (personId, otherId) =>
      attempt(async () => {
        const kept = await some(
          sql`update contact_requests set withdrawn_at = refused_at
            where from_id = ${personId} and to_id = ${otherId} and refused_at is not null
              and withdrawn_at is null returning from_id`,
        )
        const gone = await some(
          sql`delete from contact_requests
            where from_id = ${personId} and to_id = ${otherId} and refused_at is null returning from_id`,
        )
        return kept || gone
      }),
    remove: (personId, otherId) => attempt(() => unknow(personId, otherId)),
    block: (personId, otherId, when) =>
      attempt(async () => {
        // The block comes first: whatever is asked or accepted from then on is refused.
        await rows(
          sql`insert into blocks (person_id, blocked_id, since)
            values (${personId}, ${otherId}, ${at(when)}) on conflict do nothing returning person_id`,
        )
        await forgetRequests(personId, otherId)
        await unknow(personId, otherId)
        // Nobody else's request opens later what is theirs.
        await rows(
          sql`delete from contact_request_shares where to_id = ${otherId}
            and room_id in (select id from rooms where person_id = ${personId}) returning room_id`,
        )
      }),
    unblock: (personId, otherId) =>
      attempt(() =>
        some(
          sql`delete from blocks where person_id = ${personId} and blocked_id = ${otherId} returning person_id`,
        ),
      ),

    here: (personId, when) =>
      attempt(async () => {
        await rows(
          sql`insert into people_here (person_id, at) values (${personId}, ${at(when)})
            on conflict (person_id) do update set at = excluded.at returning person_id`,
        )
      }),
    whoIsHere: (personIds, since) =>
      attempt(async () => {
        const found = new Set<string>()
        for (const chunk of chunks([...new Set(personIds)]))
          for (const row of await rows<{ person_id: string }>(
            sql`select person_id from people_here where person_id in (${listed(chunk)}) and at >= ${at(since)}`,
          ))
            found.add(row.person_id)
        return found
      }),
  }
}
