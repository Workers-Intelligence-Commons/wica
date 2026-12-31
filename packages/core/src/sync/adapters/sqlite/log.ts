import { and, asc, eq, gt, lte, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { SqliteSyncDatabase } from '../../../storage.ts'
import type { SyncLog } from '../../port.ts'
import { encode, readAfter, toEntries } from '../rows.ts'
import { syncChanges, syncEntries, syncStreams } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

/**
 * The sync log on SQLite with a synchronous driver, which Durable Objects and bun:sqlite give:
 * each write runs in one synchronous transaction. `db` may be a transaction: the log then commits
 * with it.
 */
export function sqliteSyncLog(db: SqliteSyncDatabase): SyncLog {
  const headOf = (stream: string) =>
    db
      .select({ head: syncStreams.head, floor: syncStreams.floor })
      .from(syncStreams)
      .where(eq(syncStreams.stream, stream))
      .get()

  return {
    async append(stream, changes) {
      try {
        if (changes.length === 0) return ok({ head: headOf(stream)?.head ?? 0 })
        const head = db.transaction((tx) => {
          const row = tx
            .insert(syncStreams)
            .values({ stream, head: changes.length, floor: 0 })
            .onConflictDoUpdate({
              target: syncStreams.stream,
              set: { head: sql`${syncStreams.head} + ${changes.length}` },
            })
            .returning({ head: syncStreams.head })
            .get()
          const first = row.head - changes.length + 1
          tx.insert(syncChanges)
            .values(
              changes.map((c, i) => ({
                stream,
                position: first + i,
                key: c.key,
                value: c.value === null ? null : encode(c.value),
              })),
            )
            .run()
          for (const [i, c] of changes.entries()) {
            if (c.value === null) {
              tx.delete(syncEntries)
                .where(and(eq(syncEntries.stream, stream), eq(syncEntries.key, c.key)))
                .run()
            } else {
              const value = { position: first + i, value: encode(c.value) }
              tx.insert(syncEntries)
                .values({ stream, key: c.key, ...value })
                .onConflictDoUpdate({ target: [syncEntries.stream, syncEntries.key], set: value })
                .run()
            }
          }
          return row.head
        })
        return ok({ head })
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async read(stream, after, limit) {
      try {
        const row = headOf(stream)
        const rows = db
          .select({
            position: syncChanges.position,
            key: syncChanges.key,
            value: syncChanges.value,
          })
          .from(syncChanges)
          .where(and(eq(syncChanges.stream, stream), gt(syncChanges.position, after)))
          .orderBy(asc(syncChanges.position))
          .limit(limit)
          .all()
        return ok(readAfter(row, after, rows))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async snapshot(stream) {
      try {
        const result = db.transaction((tx) => {
          const row = tx
            .select({ head: syncStreams.head })
            .from(syncStreams)
            .where(eq(syncStreams.stream, stream))
            .get()
          const rows = tx
            .select({ key: syncEntries.key, value: syncEntries.value })
            .from(syncEntries)
            .where(eq(syncEntries.stream, stream))
            .all()
          return { head: row?.head ?? 0, entries: toEntries(rows) }
        })
        return ok(result)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async trim(stream, keep) {
      try {
        db.transaction((tx) => {
          const row = tx
            .select({ head: syncStreams.head, floor: syncStreams.floor })
            .from(syncStreams)
            .where(eq(syncStreams.stream, stream))
            .get()
          if (row === undefined) return
          const floor = Math.max(row.floor, row.head - keep)
          if (floor === row.floor) return
          tx.delete(syncChanges)
            .where(and(eq(syncChanges.stream, stream), lte(syncChanges.position, floor)))
            .run()
          tx.update(syncStreams).set({ floor }).where(eq(syncStreams.stream, stream)).run()
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async erase(stream) {
      try {
        db.transaction((tx) => {
          tx.delete(syncChanges).where(eq(syncChanges.stream, stream)).run()
          tx.delete(syncEntries).where(eq(syncEntries.stream, stream)).run()
          tx.delete(syncStreams).where(eq(syncStreams.stream, stream)).run()
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
