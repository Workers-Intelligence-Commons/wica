import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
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

/** A file whose bytes are all there. */
const whole = inArray(files.state, ['waiting', 'kept'])
const noCopyIn = (place: string) => or(isNull(files.copy), ne(files.copy, place))

export function postgresFileStore(db: PostgresDatabase): FileStore {
  const counted = async (which: SQL | undefined) =>
    (await db.select({ n: count() }).from(files).where(which))[0]?.n ?? 0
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
    missing: (place, after, limit) =>
      tried(async () =>
        db
          .select()
          .from(files)
          .where(and(whole, ne(files.place, place), noCopyIn(place), gt(files.id, after)))
          .orderBy(asc(files.id))
          .limit(limit),
      ),
    copiesIn: (place, after, limit) =>
      tried(async () =>
        db
          .select()
          .from(files)
          .where(and(eq(files.copy, place), gt(files.id, after)))
          .orderBy(asc(files.id))
          .limit(limit),
      ),
    giveUp: (from, to) =>
      tried(
        async () =>
          void (await db
            .update(files)
            .set({ place: to })
            .where(and(eq(files.place, from), whole, isNull(files.copy)))),
      ),
    lose: (place) =>
      tried(async () => {
        await db
          .update(files)
          .set({ place: sql`${files.copy}`, copy: null })
          .where(and(eq(files.place, place), isNotNull(files.copy)))
        await db.update(files).set({ copy: null }).where(eq(files.copy, place))
        await db
          .update(files)
          .set({ state: 'lost' })
          .where(and(eq(files.place, place), whole))
        await db
          .update(files)
          .set({ state: 'leaving', name: '' })
          .where(and(eq(files.place, place), eq(files.state, 'arriving')))
      }),
    regain: (place) =>
      tried(
        async () =>
          void (await db
            .update(files)
            .set({ state: 'waiting' })
            .where(and(eq(files.place, place), eq(files.state, 'lost')))),
      ),
    counted: (place) =>
      tried(async () => ({
        alone: await counted(and(eq(files.place, place), whole, isNull(files.copy))),
        lost: await counted(and(eq(files.place, place), eq(files.state, 'lost'))),
      })),
    addCopy: (id, place) =>
      tried(async () => {
        const added = await db
          .update(files)
          .set({ copy: place })
          .where(and(eq(files.id, id), whole, ne(files.place, place), isNull(files.copy)))
          .returning({ id: files.id })
        return added.length > 0
      }),
    dropCopy: (id, place) =>
      tried(
        async () =>
          void (await db
            .update(files)
            .set({ copy: null })
            .where(and(eq(files.id, id), eq(files.copy, place)))),
      ),
    readFrom: (place) =>
      tried(
        async () =>
          void (await db
            .update(files)
            .set({ place, copy: sql`${files.place}` })
            .where(eq(files.copy, place))),
      ),
    held: (place) =>
      tried(async () => {
        const here = or(eq(files.place, place), eq(files.copy, place))
        return {
          total: await counted(whole),
          whole: await counted(and(whole, here)),
          named: await counted(here),
        }
      }),
  }
}
