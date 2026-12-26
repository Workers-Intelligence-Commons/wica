import { and, asc, eq, gt, inArray, lte } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import { chunks, type PostgresDatabase } from '../../../storage.ts'
import type { FileStore, StorageUnavailable, StoredFile } from '../../port.ts'
import { files } from './schema.ts'

/** What `work` gives, its failure as the port names it. */
const tried = async <A>(work: () => Promise<A>): Promise<Result<A, StorageUnavailable>> => {
  try {
    return ok(await work())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export function postgresFileStore(db: PostgresDatabase): FileStore {
  return {
    insert: (file) => tried(async () => void (await db.insert(files).values(file))),
    get: (id) =>
      tried(async () => (await db.select().from(files).where(eq(files.id, id)))[0] ?? null),
    of: (conversationIds) =>
      tried(async () => {
        const found: StoredFile[] = []
        for (const ids of chunks(conversationIds))
          found.push(...(await db.select().from(files).where(inArray(files.conversationId, ids))))
        return found.toSorted(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1),
        )
      }),
    move: (id, { from, before }, to) =>
      tried(async () => {
        const moved = await db
          .update(files)
          .set(to)
          .where(
            and(
              eq(files.id, id),
              inArray(files.state, [...from]),
              ...(before === undefined ? [] : [lte(files.createdAt, before)]),
            ),
          )
          .returning({ id: files.id })
        return moved.length > 0
      }),
    remove: (id) =>
      tried(
        async () =>
          void (await db.delete(files).where(and(eq(files.id, id), eq(files.state, 'leaving')))),
      ),
    due: ({ states, before, person, after, limit }) =>
      tried(async () =>
        db
          .select()
          .from(files)
          .where(
            and(
              inArray(files.state, [...states]),
              lte(files.createdAt, before),
              gt(files.id, after),
              ...(person === undefined ? [] : [eq(files.person, person)]),
            ),
          )
          .orderBy(asc(files.id))
          .limit(limit),
      ),
    give: (conversationIds, person) =>
      tried(async () => {
        for (const ids of chunks(conversationIds))
          await db.update(files).set({ person }).where(inArray(files.conversationId, ids))
      }),
  }
}
