import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, lte, sql } from 'drizzle-orm'
import { shelfStream } from '@workers-intelligence-commons/wica-client/protocol'
import { fail, ok, type Result } from '../../../result.ts'
import { chunks, type SqliteSyncDatabase } from '../../../storage.ts'
import type { SyncLog, SyncLogOn, SyncStorageFailure } from '../../../sync/port.ts'
import { byRoom, type ShelfStore, type StorageUnavailable, type Thing } from '../../port.ts'
import { entryOf, STREAM_KEPT } from '../../view.ts'
import { shelfSaves, shelfThings, shelfVersions } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

/** Keeps the room a transaction changed, and the writes of its stream. */
type Told = (room: string, ...writes: Promise<Result<unknown, SyncStorageFailure>>[]) => void

/** What a list reads of a thing, without what it holds. */
const { body: _body, data: _data, ...head } = getTableColumns(shelfThings)

/** Writes the things as they now are to their rooms' streams. */
function tell(log: SyncLog, told: Told, things: readonly Thing[]) {
  for (const [room, some] of byRoom(things))
    told(
      room,
      log.append(shelfStream(room), some.map(entryOf)),
      log.trim(shelfStream(room), STREAM_KEPT),
    )
}

/**
 * The shelves on SQLite with a synchronous driver, which Durable Objects and bun:sqlite give. A
 * change of a thing and its entry in the shelf's stream commit in one transaction; `changed` then
 * wakes its readers.
 */
export function sqliteShelfStore(
  db: SqliteSyncDatabase,
  logOn: SyncLogOn<SqliteSyncDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): ShelfStore {
  /**
   * Runs `work` in one synchronous transaction with the entries it writes to the streams. The log
   * writes inside it, and a write that failed is known only once it committed: the shelf then holds
   * the change, whose readers find it with the next one.
   */
  async function within<A>(
    work: (tx: SqliteSyncDatabase, log: SyncLog, told: Told) => A,
  ): Promise<Result<A, StorageUnavailable>> {
    const rooms = new Set<string>()
    const writes: Promise<Result<unknown, SyncStorageFailure>>[] = []
    let value: A
    try {
      value = db.transaction((tx) =>
        work(tx, logOn(tx), (room, ...done) => {
          rooms.add(room)
          writes.push(...done)
        }),
      )
    } catch (cause) {
      return unavailable(cause)
    }
    for (const write of await Promise.all(writes))
      if (!write.ok) return unavailable(write.failure.cause)
    for (const room of rooms) await changed(shelfStream(room))
    return ok(value)
  }

  return {
    async of(rooms) {
      try {
        const found: Thing[] = []
        for (const some of chunks(rooms))
          found.push(
            ...db
              .select(head)
              .from(shelfThings)
              .where(inArray(shelfThings.room, some))
              .orderBy(asc(shelfThings.createdAt), asc(shelfThings.id))
              .all(),
          )
        return ok(found)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async get(id) {
      try {
        return ok(db.select().from(shelfThings).where(eq(shelfThings.id, id)).get() ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async from(room, source) {
      try {
        return ok(
          db
            .select()
            .from(shelfThings)
            .where(and(eq(shelfThings.room, room), eq(shelfThings.source, source)))
            .get() ?? null,
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async add(thing, action) {
      return within((tx, log, told) => {
        const added = tx
          .insert(shelfThings)
          .values(thing)
          .onConflictDoNothing()
          .returning(head)
          .get()
        if (added === undefined) return false
        if (thing.kind === 'text')
          tx.insert(shelfVersions)
            .values({
              thing: thing.id,
              version: thing.version,
              text: thing.body ?? '',
              by: thing.by,
              at: thing.updatedAt,
            })
            .run()
        if (action !== null) tx.insert(shelfSaves).values({ thing: thing.id, action }).run()
        tell(log, told, [added])
        return true
      })
    },
    async change(id, revision, patch, { version, without = [], action = null } = {}) {
      const done = await within((tx, log, told) => {
        const after = tx
          .update(shelfThings)
          .set({ ...patch, revision: revision + 1 })
          .where(and(eq(shelfThings.id, id), eq(shelfThings.revision, revision)))
          .returning()
          .get()
        if (after === undefined) return null
        if (version !== undefined)
          tx.insert(shelfVersions)
            .values({ thing: id, ...version })
            .run()
        if (without.length > 0)
          tx.delete(shelfVersions)
            .where(and(eq(shelfVersions.thing, id), inArray(shelfVersions.version, [...without])))
            .run()
        if (action !== null) tx.insert(shelfSaves).values({ thing: id, action }).run()
        tell(log, told, [after])
        return after
      })
      if (!done.ok) return done
      return done.value === null ? fail({ _tag: 'Stale' }) : ok(done.value)
    },
    async arrange(ids, to) {
      return within((tx, log, told) => {
        const moved: Thing[] = []
        for (const some of chunks(ids))
          moved.push(
            ...tx
              .update(shelfThings)
              .set({ ...to, revision: sql`${shelfThings.revision} + 1` })
              .where(inArray(shelfThings.id, some))
              .returning(head)
              .all(),
          )
        tell(log, told, moved)
      })
    },
    async versions(id) {
      try {
        return ok(
          db
            .select({ version: shelfVersions.version, by: shelfVersions.by, at: shelfVersions.at })
            .from(shelfVersions)
            .where(eq(shelfVersions.thing, id))
            .orderBy(desc(shelfVersions.version))
            .all(),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async version(id, version) {
      try {
        const row = db
          .select()
          .from(shelfVersions)
          .where(and(eq(shelfVersions.thing, id), eq(shelfVersions.version, version)))
          .get()
        if (row === undefined) return ok(null)
        const { thing: _thing, ...found } = row
        return ok(found)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async acted(id, action) {
      try {
        const row = db
          .select({ action: shelfSaves.action })
          .from(shelfSaves)
          .where(and(eq(shelfSaves.thing, id), eq(shelfSaves.action, action)))
          .get()
        return ok(row !== undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async open(room, id, at) {
      try {
        db.transaction((tx) => {
          tx.update(shelfThings)
            .set({ openedAt: null })
            .where(and(eq(shelfThings.room, room), isNotNull(shelfThings.openedAt)))
            .run()
          if (id !== null)
            tx.update(shelfThings)
              .set({ openedAt: at })
              .where(and(eq(shelfThings.room, room), eq(shelfThings.id, id)))
              .run()
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takenBefore(before, limit) {
      try {
        return ok(
          db
            .select(head)
            .from(shelfThings)
            .where(lte(shelfThings.takenAt, before))
            .orderBy(asc(shelfThings.takenAt), asc(shelfThings.id))
            .limit(limit)
            .all(),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async firstTakenAt() {
      try {
        const row = db
          .select({ at: shelfThings.takenAt })
          .from(shelfThings)
          .where(isNotNull(shelfThings.takenAt))
          .orderBy(asc(shelfThings.takenAt))
          .limit(1)
          .get()
        return ok(row?.at ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async erase(room, ids) {
      if (ids.length === 0) return ok(undefined)
      return within((tx, log, told) => {
        for (const some of chunks(ids)) {
          tx.delete(shelfVersions).where(inArray(shelfVersions.thing, some)).run()
          tx.delete(shelfSaves).where(inArray(shelfSaves.thing, some)).run()
          tx.delete(shelfThings)
            .where(and(eq(shelfThings.room, room), inArray(shelfThings.id, some)))
            .run()
        }
        told(
          room,
          log.append(
            shelfStream(room),
            ids.map((key) => ({ key, value: null })),
          ),
          log.trim(shelfStream(room), 0),
        )
      })
    },
    async eraseRooms(rooms) {
      return within((tx, log, told) => {
        for (const some of chunks(rooms)) {
          const inRooms = tx
            .select({ id: shelfThings.id })
            .from(shelfThings)
            .where(inArray(shelfThings.room, some))
          tx.delete(shelfVersions).where(inArray(shelfVersions.thing, inRooms)).run()
          tx.delete(shelfSaves).where(inArray(shelfSaves.thing, inRooms)).run()
          tx.delete(shelfThings).where(inArray(shelfThings.room, some)).run()
        }
        for (const room of rooms) {
          told(room, log.erase(shelfStream(room)))
        }
      })
    },
  }
}
