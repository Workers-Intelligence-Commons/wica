// The links that give a copy of a Wicamarade, whatever the database (ADR 0109).

import { type SQL, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../result.ts'
import {
  namesNothing,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type { Gift, GiftedParts, GiftStore, StorageUnavailable } from '../port.ts'

type Row = {
  readonly id: string
  readonly token: string
  readonly room_id: string
  readonly made_by: string
  readonly parts: string
  readonly created_at: number | string | Date
}

const giftOf = (row: Row): Gift => ({
  id: row.id,
  token: row.token,
  agentId: row.room_id,
  madeBy: row.made_by,
  parts: JSON.parse(row.parts) as GiftedParts,
  createdAt: new Date(row.created_at),
})

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, StorageUnavailable>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export function giftStore(db: PostgresDatabase | SqliteDatabase): GiftStore {
  const lite = 'run' in db
  const some = async (query: SQL) => (await rowsFrom(db, query)).length > 0
  const where = async (condition: SQL) =>
    (
      await rowsFrom<Row>(db, sql`select * from gifts where ${condition} order by created_at, id`)
    ).map(giftOf)
  return {
    async make({ id, token, agentId, madeBy, parts, createdAt }, most) {
      const at = lite
        ? sql`${createdAt.getTime()}`
        : sql`cast(${createdAt.toISOString()} as timestamptz)`
      const made = await attempt(() =>
        some(
          sql`insert into gifts (id, token, room_id, made_by, parts, created_at)
            select ${id}, ${token}, ${agentId}, ${madeBy}, ${JSON.stringify(parts)}, ${at}
              where (select count(*) from gifts where room_id = ${agentId}) < ${most}
            returning id`,
        ),
      )
      return !made.ok && namesNothing(made.failure.cause) ? fail({ _tag: 'NotFound' }) : made
    },
    byToken: (token) => attempt(async () => (await where(sql`token = ${token}`))[0] ?? null),
    of: (personId) => attempt(() => where(sql`made_by = ${personId}`)),
    opensTo: (id, personId) =>
      attempt(() => {
        const known =
          personId === null
            ? sql``
            : sql` and not exists (select 1 from blocks
                where (person_id = gifts.made_by and blocked_id = ${personId})
                  or (person_id = ${personId} and blocked_id = gifts.made_by))`
        return some(
          sql`select id from gifts where id = ${id} and not exists (select 1 from people
            where people.id = gifts.made_by and deactivated_at is not null)${known}`,
        )
      }),
    cut: (personId, id) =>
      attempt(() =>
        some(sql`delete from gifts where id = ${id} and made_by = ${personId} returning id`),
      ),
  }
}
