import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, lte, sql } from 'drizzle-orm'
import { shelfStream } from '@workers-intelligence-commons/wica-client/protocol'
import { fail, ok, type Result } from '../../../result.ts'
import { chunks, type PostgresDatabase } from '../../../storage.ts'
import type { SyncLog, SyncLogOn, SyncStorageFailure } from '../../../sync/port.ts'
import { byRoom, type ShelfStore, type StorageUnavailable, type Thing } from '../../port.ts'
import { entryOf, STREAM_KEPT } from '../../view.ts'
import { shelfSaves, shelfThings, shelfVersions } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

/** What a write of the log gave; a failed one undoes the transaction. */
const held = <A>(result: Result<A, SyncStorageFailure>): A => {
  if (!result.ok) throw result.failure.cause
  return result.value
}

/** What a list reads of a thing, without what it holds. */
const { body: _body, data: _data, ...head } = getTableColumns(shelfThings)

/** Writes the things as they now are to their rooms' streams. */
async function tell(log: SyncLog, touch: (room: string) => void, things: readonly Thing[]) {
  for (const [room, some] of byRoom(things)) {
    held(await log.append(shelfStream(room), some.map(entryOf)))
    held(await log.trim(shelfStream(room), STREAM_KEPT))
    touch(room)
  }
}

/**
 * The shelves on Postgres. A change of a thing and its entry in the shelf's stream commit in one
 * transaction; `changed` then wakes its readers.
 */
export function postgresShelfStore(
  db: PostgresDatabase,
  logOn: SyncLogOn<PostgresDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): ShelfStore {
  /** Runs `work` in one transaction with the entries it writes to the streams. */
  async function within<A>(
    work: (tx: PostgresDatabase, log: SyncLog, touch: (room: string) => void) => Promise<A>,
  ): Promise<Result<A, StorageUnavailable>> {
    const rooms = new Set<string>()
    let value: A
    try {
      value = await db.transaction((tx) => work(tx, logOn(tx), (room) => rooms.add(room)))
    } catch (cause) {
      return unavailable(cause)
    }
    for (const room of rooms) await changed(shelfStream(room))
    return ok(value)
  }

  return {
    async of(rooms) {
      try {
        const found: Thing[] = []
        for (const some of chunks(rooms))
          found.push(
            ...(await db
              .select(head)
              .from(shelfThings)
              .where(inArray(shelfThings.room, some))
              .orderBy(asc(shelfThings.createdAt), asc(shelfThings.id))),
          )
        return ok(found)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async get(id) {
      try {
        return ok((await db.select().from(shelfThings).where(eq(shelfThings.id, id)))[0] ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async from(room, source) {
      try {
        return ok(
          (
            await db
              .select()
              .from(shelfThings)
              .where(and(eq(shelfThings.room, room), eq(shelfThings.source, source)))
          )[0] ?? null,
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async add(thing, action) {
      return within(async (tx, log, touch) => {
        const added = (
          await tx.insert(shelfThings).values(thing).onConflictDoNothing().returning(head)
        )[0]
        if (added === undefined) return false
        if (thing.kind === 'text')
          await tx.insert(shelfVersions).values({
            thing: thing.id,
            version: thing.version,
            text: thing.body ?? '',
            by: thing.by,
            at: thing.updatedAt,
          })
        if (action !== null) await tx.insert(shelfSaves).values({ thing: thing.id, action })

        await tell(log, touch, [added])
        return true
      })
    },
    async change(id, revision, patch, { version, without = [], action = null } = {}) {
      const done = await within(async (tx, log, touch) => {
        const after = (
          await tx
            .update(shelfThings)
            .set({ ...patch, revision: revision + 1 })
            .where(and(eq(shelfThings.id, id), eq(shelfThings.revision, revision)))
            .returning()
        )[0]
        if (after === undefined) return null
        if (version !== undefined) await tx.insert(shelfVersions).values({ thing: id, ...version })
        if (without.length > 0)
          await tx
            .delete(shelfVersions)
            .where(and(eq(shelfVersions.thing, id), inArray(shelfVersions.version, [...without])))

        if (action !== null) await tx.insert(shelfSaves).values({ thing: id, action })
        await tell(log, touch, [after])
        return after
      })
      if (!done.ok) return done
      return done.value === null ? fail({ _tag: 'Stale' }) : ok(done.value)
    },
    async arrange(ids, to) {
      return within(async (tx, log, touch) => {
        const moved: Thing[] = []
        for (const some of chunks(ids))
          moved.push(
            ...(await tx
              .update(shelfThings)
              .set({ ...to, revision: sql`${shelfThings.revision} + 1` })
              .where(inArray(shelfThings.id, some))
              .returning(head)),
          )
        await tell(log, touch, moved)
      })
    },
    async versions(id) {
      try {
        return ok(
          await db
            .select({ version: shelfVersions.version, by: shelfVersions.by, at: shelfVersions.at })
            .from(shelfVersions)
            .where(eq(shelfVersions.thing, id))
            .orderBy(desc(shelfVersions.version)),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async version(id, version) {
      try {
        const row = (
          await db
            .select()
            .from(shelfVersions)
            .where(and(eq(shelfVersions.thing, id), eq(shelfVersions.version, version)))
        )[0]
        if (row === undefined) return ok(null)
        const { thing: _thing, ...found } = row
        return ok(found)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async acted(id, action) {
      try {
        const row = (
          await db
            .select({ action: shelfSaves.action })
            .from(shelfSaves)
            .where(and(eq(shelfSaves.thing, id), eq(shelfSaves.action, action)))
        )[0]
        return ok(row !== undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async open(room, id, at) {
      try {
        await db.transaction(async (tx) => {
          await tx
            .update(shelfThings)
            .set({ openedAt: null })
            .where(and(eq(shelfThings.room, room), isNotNull(shelfThings.openedAt)))

          if (id !== null)
            await tx
              .update(shelfThings)
              .set({ openedAt: at })
              .where(and(eq(shelfThings.room, room), eq(shelfThings.id, id)))
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takenBefore(before, limit) {
      try {
        return ok(
          await db
            .select(head)
            .from(shelfThings)
            .where(lte(shelfThings.takenAt, before))
            .orderBy(asc(shelfThings.takenAt), asc(shelfThings.id))
            .limit(limit),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async firstTakenAt() {
      try {
        const row = (
          await db
            .select({ at: shelfThings.takenAt })
            .from(shelfThings)
            .where(isNotNull(shelfThings.takenAt))
            .orderBy(asc(shelfThings.takenAt))
            .limit(1)
        )[0]
        return ok(row?.at ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async erase(room, ids) {
      if (ids.length === 0) return ok(undefined)
      return within(async (tx, log, touch) => {
        for (const some of chunks(ids)) {
          await tx.delete(shelfVersions).where(inArray(shelfVersions.thing, some))
          await tx.delete(shelfSaves).where(inArray(shelfSaves.thing, some))
          await tx
            .delete(shelfThings)
            .where(and(eq(shelfThings.room, room), inArray(shelfThings.id, some)))
        }
        held(
          await log.append(
            shelfStream(room),
            ids.map((key) => ({ key, value: null })),
          ),
        )
        held(await log.trim(shelfStream(room), 0))
        touch(room)
      })
    },
    async eraseRooms(rooms) {
      return within(async (tx, log, touch) => {
        for (const some of chunks(rooms)) {
          const inRooms = tx
            .select({ id: shelfThings.id })
            .from(shelfThings)
            .where(inArray(shelfThings.room, some))
          await tx.delete(shelfVersions).where(inArray(shelfVersions.thing, inRooms))
          await tx.delete(shelfSaves).where(inArray(shelfSaves.thing, inRooms))
          await tx.delete(shelfThings).where(inArray(shelfThings.room, some))
        }
        for (const room of rooms) {
          held(await log.erase(shelfStream(room)))
          touch(room)
        }
      })
    },
  }
}
