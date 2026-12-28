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
    async make({ id, token, roomId, kind, level, madeBy, fromAccess, createdAt }) {
      const made = await attempt(() =>
        rowsFrom(
          db,
          sql`insert into links (id, token, room_id, kind, level, made_by, from_access, created_at)
            values (${id}, ${token}, ${roomId}, ${kind}, ${level}, ${madeBy},
              ${lite ? Number(fromAccess) : fromAccess},
              ${lite ? createdAt.getTime() : createdAt.toISOString()}) returning id`,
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
    close: (id) =>
      attempt(
        async () =>
          (await rowsFrom(db, sql`delete from links where id = ${id} returning id`)).length > 0,
      ),
  }
}
