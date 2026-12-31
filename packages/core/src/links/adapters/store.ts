// The links that open a room, whatever the database (ADR 0087).

import { type SQL, sql } from 'drizzle-orm'
import type { LinkedKind } from '../../access-rows.ts'
import { fail, ok, type Result } from '../../result.ts'
import {
  chunks,
  listed,
  namesNothing,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type { Link, LinkLevel, LinksFailure, LinkStore } from '../port.ts'

type Row = {
  readonly id: string
  readonly token: string
  readonly room_id: string
  readonly kind: LinkedKind
  readonly level: LinkLevel
  readonly made_by: string
  readonly from_access: boolean | number
  readonly created_at: number | string | Date
  readonly by_bank: boolean | number
  readonly bank_id: string | null
}

const linkOf = (row: Row): Link => ({
  id: row.id,
  token: row.token,
  roomId: row.room_id,
  kind: row.kind,
  level: row.level,
  madeBy: row.made_by,
  fromAccess: Boolean(row.from_access),
  createdAt: new Date(row.created_at),
  ...(row.by_bank ? { paidBy: { bankId: row.bank_id } } : {}),
})

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, LinksFailure>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export function linkStore(db: PostgresDatabase | SqliteDatabase): LinkStore {
  const lite = 'run' in db
  const where = async (condition: SQL) =>
    (
      await rowsFrom<Row>(db, sql`select * from links where ${condition} order by created_at, id`)
    ).map(linkOf)
  const one = (condition: SQL) => attempt(async () => (await where(condition))[0] ?? null)
  return {
    async make({ id, token, roomId, kind, level, madeBy, fromAccess, createdAt, paidBy }) {
      const made = await attempt(() =>
        rowsFrom(
          db,
          sql`insert into links (id, token, room_id, kind, level, made_by, from_access, created_at, by_bank, bank_id)
            values (${id}, ${token}, ${roomId}, ${kind}, ${level}, ${madeBy},
              ${lite ? Number(fromAccess) : fromAccess},
              ${lite ? createdAt.getTime() : createdAt.toISOString()},
              ${lite ? Number(paidBy !== undefined) : paidBy !== undefined}, ${paidBy?.bankId ?? null}) returning id`,
        ),
      )
      if (made.ok) return ok(undefined)
      return namesNothing(made.failure.cause) ? fail({ _tag: 'NotFound' }) : made
    },
    get: (id) => one(sql`id = ${id}`),
    byToken: (token) => one(sql`token = ${token}`),
    of: (roomIds) =>
      attempt(async () => {
        const found: Link[] = []
        for (const some of chunks([...new Set(roomIds)]))
          found.push(...(await where(sql`room_id in (${listed(some)})`)))
        return found
      }),
    madeFromAccess: (personId) =>
      attempt(() =>
        rowsFrom<{ kind: LinkedKind; id: string }>(
          db,
          sql`select distinct kind, room_id as id from links
            where made_by = ${personId} and from_access = ${lite ? 1 : true} order by id`,
        ),
      ),
    opensTo: (id, personId) =>
      attempt(async () => {
        const known =
          personId === null
            ? sql``
            : sql` and not exists (select 1 from blocks where (blocked_id = ${personId}
                  and person_id in (links.made_by, rooms.person_id))
                  or (person_id = ${personId} and blocked_id = rooms.person_id))
                and not exists (select 1 from link_removals
                  where link_id = links.id and person_id = ${personId})`
        const found = await rowsFrom(
          db,
          sql`select links.id from links join rooms on rooms.id = links.room_id
            where links.id = ${id} and not exists (select 1 from people
              where people.id in (links.made_by, rooms.person_id) and deactivated_at is not null)${known}`,
        )
        return found.length > 0
      }),
    remove: (ids, personId) =>
      attempt(async () => {
        for (const id of ids)
          await rowsFrom(
            db,
            sql`insert into link_removals (link_id, person_id)
              select id, cast(${personId} as text) from links where id = ${id}
              on conflict do nothing returning link_id`,
          )
      }),
    removeToo: (from, to) =>
      attempt(async () => {
        await rowsFrom(
          db,
          sql`insert into link_removals (link_id, person_id)
            select link_id, cast(${to} as text) from link_removals where person_id = ${from}
            on conflict do nothing returning link_id`,
        )
      }),
    part: (owner, personId) =>
      attempt(async () => {
        const closed = await rowsFrom<{ kind: LinkedKind; id: string }>(
          db,
          sql`delete from links where made_by = ${personId}
            and room_id in (select id from rooms where person_id = ${owner}) returning kind, room_id as id`,
        )
        return closed
      }),
    close: (id) =>
      attempt(
        async () =>
          (await rowsFrom(db, sql`delete from links where id = ${id} returning id`)).length > 0,
      ),
  }
}
