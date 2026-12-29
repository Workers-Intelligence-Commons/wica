// Who each thing is shared with, in the tables of accesses, whatever the database (ADR 0082).

import { sql } from 'drizzle-orm'
import { accessRows, LINKED_KINDS, SHARED_KINDS, type SharedKind } from '../../access-rows.ts'
import { fail, ok, type Result } from '../../result.ts'
import { chunks, namesNothing, type PostgresDatabase, type SqliteDatabase } from '../../storage.ts'
import type { AccessFailure, AccessStore } from '../port.ts'

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, AccessFailure>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export function accessStore(db: PostgresDatabase | SqliteDatabase): AccessStore {
  const run = async (query: Parameters<SqliteDatabase['run']>[0]) =>
    void ('run' in db ? await db.run(query) : await db.execute(query as never))
  const rows = (kind: SharedKind) => accessRows(db, kind)
  return {
    of: (kind, id) => attempt(async () => (await rows(kind).of([id])).get(id) ?? []),
    ofAll: (kind, ids) => attempt(() => rows(kind).of(ids)),
    reaching: (kind, id, audience) => attempt(() => rows(kind).reaching(audience, id)),
    sharedWith: (audience, kinds = SHARED_KINDS) =>
      attempt(async () => {
        const found = await Promise.all(
          kinds.map(async (kind) =>
            (await rows(kind).reaching(audience)).map((it) => ({ kind, ...it })),
          ),
        )
        return found.flat()
      }),
    givenFromAccess: (personId) =>
      attempt(async () => {
        const found = await Promise.all(
          SHARED_KINDS.map(async (kind) =>
            (await rows(kind).givenFromAccess(personId)).map((id) => ({ kind, id })),
          ),
        )
        return found.flat()
      }),
    async give(kind, id, access, room) {
      const given = await attempt(async () => {
        if (kind === 'folder' && room !== undefined)
          await run(
            sql`insert into shelf_folders (id, room_id) values (${id}, ${room}) on conflict do nothing`,
          )
        await rows(kind).give(id, access)
      })
      return given.ok || !namesNothing(given.failure.cause) ? given : fail({ _tag: 'NotFound' })
    },
    take: (kind, id, to, by) => attempt(() => rows(kind).take(id, to, by)),
    through: (link) =>
      attempt(async () => [
        ...new Set(
          (await Promise.all(LINKED_KINDS.map((kind) => rows(kind).through(link)))).flat(),
        ),
      ]),
    handOver: (from, to) =>
      attempt(async () => {
        for (const kind of LINKED_KINDS) await rows(kind).handOver(from, to)
      }),
    takeAll: (givenBy, personId) =>
      attempt(async () => {
        const taken: { kind: SharedKind; id: string }[] = []
        for (const kind of SHARED_KINDS)
          for (const id of await rows(kind).takeAll(givenBy, personId)) taken.push({ kind, id })
        return taken
      }),
    part: (owner, personId) =>
      attempt(async () => {
        const taken: { kind: SharedKind; id: string }[] = []
        for (const kind of SHARED_KINDS)
          for (const id of await rows(kind).part(owner, personId)) taken.push({ kind, id })
        return taken
      }),
    forgetFolders: (ids) =>
      attempt(async () => {
        for (const some of chunks(ids))
          await run(
            sql`delete from shelf_folders where id in (${sql.join(
              some.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          )
      }),
  }
}
