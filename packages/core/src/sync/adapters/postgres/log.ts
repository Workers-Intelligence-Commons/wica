import { and, asc, eq, gt, lte, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { SyncLog } from '../../port.ts'
import { encode, readAfter, toEntries } from '../rows.ts'
import { syncChanges, syncEntries, syncStreams } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

/** The sync log on Postgres. `db` may be a transaction: the log then commits with it. */
export function postgresSyncLog(db: PostgresDatabase): SyncLog {
  return {
    async append(stream, changes) {
      try {
        if (changes.length === 0) {
          const [row] = await db
            .select({ head: syncStreams.head })
            .from(syncStreams)
            .where(eq(syncStreams.stream, stream))
          return ok({ head: row?.head ?? 0 })
        }
        const head = await db.transaction(async (tx) => {
          // The upsert locks the stream's row, so appends to one stream number one after another.
          const [row] = await tx
            .insert(syncStreams)
            .values({ stream, head: changes.length, floor: 0 })
            .onConflictDoUpdate({
              target: syncStreams.stream,
              set: { head: sql`${syncStreams.head} + ${changes.length}` },
            })
            .returning({ head: syncStreams.head })
          if (row === undefined) throw new Error('the upsert returned no row')
          const first = row.head - changes.length + 1
          await tx.insert(syncChanges).values(
            changes.map((c, i) => ({
              stream,
              position: first + i,
              key: c.key,
              value: c.value === null ? null : encode(c.value),
            })),
          )
          for (const [i, c] of changes.entries()) {
            if (c.value === null) {
              await tx
                .delete(syncEntries)
                .where(and(eq(syncEntries.stream, stream), eq(syncEntries.key, c.key)))
            } else {
              const value = { position: first + i, value: encode(c.value) }
              await tx
                .insert(syncEntries)
                .values({ stream, key: c.key, ...value })
                .onConflictDoUpdate({ target: [syncEntries.stream, syncEntries.key], set: value })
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
        const [row] = await db
          .select({ head: syncStreams.head, floor: syncStreams.floor })
          .from(syncStreams)
          .where(eq(syncStreams.stream, stream))
        const rows = await db
          .select({
            position: syncChanges.position,
            key: syncChanges.key,
            value: syncChanges.value,
          })
          .from(syncChanges)
          .where(and(eq(syncChanges.stream, stream), gt(syncChanges.position, after)))
          .orderBy(asc(syncChanges.position))
          .limit(limit)
        return ok(readAfter(row, after, rows))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async snapshot(stream) {
      try {
        const result = await db.transaction(
          async (tx) => {
            const [row] = await tx
              .select({ head: syncStreams.head })
              .from(syncStreams)
              .where(eq(syncStreams.stream, stream))
            const rows = await tx
              .select({ key: syncEntries.key, value: syncEntries.value })
              .from(syncEntries)
              .where(eq(syncEntries.stream, stream))
            return { head: row?.head ?? 0, entries: toEntries(rows) }
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        )
        return ok(result)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async trim(stream, keep) {
      try {
        await db.transaction(async (tx) => {
          const [row] = await tx
            .select({ head: syncStreams.head, floor: syncStreams.floor })
            .from(syncStreams)
            .where(eq(syncStreams.stream, stream))
            .for('update')
          if (row === undefined) return
          const floor = Math.max(row.floor, row.head - keep)
          if (floor === row.floor) return
          await tx
            .delete(syncChanges)
            .where(and(eq(syncChanges.stream, stream), lte(syncChanges.position, floor)))
          await tx.update(syncStreams).set({ floor }).where(eq(syncStreams.stream, stream))
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async erase(stream) {
      try {
        await db.transaction(async (tx) => {
          await tx.delete(syncChanges).where(eq(syncChanges.stream, stream))
          await tx.delete(syncEntries).where(eq(syncEntries.stream, stream))
          await tx.delete(syncStreams).where(eq(syncStreams.stream, stream))
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
