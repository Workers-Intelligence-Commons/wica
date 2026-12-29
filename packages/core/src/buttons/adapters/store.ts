// The buttons of people, whatever the database (ADR 0091).

import { type SQL, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../result.ts'
import {
  chunks,
  listed,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type { ButtonStore, OwnButton, StorageUnavailable } from '../port.ts'

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, StorageUnavailable>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export function buttonStore(db: PostgresDatabase | SqliteDatabase): ButtonStore {
  const lite = 'run' in db
  const some = async (query: SQL) => (await rowsFrom(db, query)).length > 0
  return {
    of: (personId) =>
      attempt(() =>
        rowsFrom<OwnButton>(
          db,
          sql`select id, room, name, text from own_buttons
            where person_id = ${personId} order by made_at, id`,
        ),
      ),
    add: (personId, { id, room, name, text }, at, most) =>
      attempt(() => {
        const made = lite ? sql`${at.getTime()}` : sql`cast(${at.toISOString()} as timestamptz)`
        return some(
          sql`insert into own_buttons (id, person_id, room, name, text, made_at)
            select ${id}, ${personId}, ${room}, ${name}, ${text}, ${made}
              where (select count(*) from own_buttons where person_id = ${personId}) < ${most}
            returning id`,
        )
      }),
    change: (personId, id, { name, text }) =>
      attempt(() =>
        some(
          sql`update own_buttons set name = ${name}, text = ${text}
            where id = ${id} and person_id = ${personId} returning id`,
        ),
      ),
    remove: (personId, id) =>
      attempt(() =>
        some(
          sql`delete from own_buttons where id = ${id} and person_id = ${personId} returning id`,
        ),
      ),
    forgetRooms: (rooms) =>
      attempt(async () => {
        for (const chunk of chunks([...new Set(rooms)]))
          await rowsFrom(
            db,
            sql`delete from own_buttons where room in (${listed(chunk)}) returning id`,
          )
      }),
  }
}
