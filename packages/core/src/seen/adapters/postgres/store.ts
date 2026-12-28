import { and, asc, eq } from 'drizzle-orm'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn } from '../../../sync/port.ts'
import type { SeenStore, StorageUnavailable } from '../../port.ts'
import { encodeAlone, entryOf, goneEntry, grown, onePerJournal, roomOf, toMark } from '../rows.ts'
import { rooms } from '../../../agents/adapters/postgres/schema.ts'
import { seenMarks } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

const at = (personId: string, journal: string) =>
  and(eq(seenMarks.personId, personId), eq(seenMarks.journal, journal))

type Tx = Parameters<Parameters<PostgresDatabase['transaction']>[0]>[0]

/**
 * What people have seen, on Postgres, beside the person's index stream. `changed` wakes the readers
 * of a stream.
 */
export function postgresSeenStore(
  db: PostgresDatabase,
  logOn: SyncLogOn<PostgresDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): SeenStore {
  const columns = { journal: seenMarks.journal, upTo: seenMarks.upTo, alone: seenMarks.alone }

  /** Runs `work` and appends the changes it gives to the person's index, in one transaction. */
  async function withIndex(personId: string, work: (tx: Tx) => Promise<readonly ChangeInput[]>) {
    const stream = indexStream(personId)
    try {
      const wrote = await db.transaction(async (tx) => {
        const changes = await work(tx)
        if (changes.length === 0) return false
        const written = await logOn(tx).append(stream, changes)
        if (!written.ok) throw written.failure.cause
        return true
      })
      if (wrote) await changed(stream)
      return ok(undefined)
    } catch (cause) {
      return unavailable(cause)
    }
  }

  return {
    mark: (personId, marks) =>
      withIndex(personId, async (tx) => {
        const changes: ChangeInput[] = []
        for (const mark of onePerJournal(marks)) {
          // The row exists, then is locked, before it is read: a write at the same time waits, and
          // reads what this one leaves.
          const [room] = await tx
            .select({ id: rooms.id })
            .from(rooms)
            .where(eq(rooms.id, roomOf(mark.journal)))
          const made = await tx
            .insert(seenMarks)
            .values({
              personId,
              roomId: room?.id ?? null,
              journal: mark.journal,
              upTo: mark.upTo,
              alone: encodeAlone(mark),
            })
            .onConflictDoNothing()
            .returning({ journal: seenMarks.journal })
          if (made.length > 0) {
            changes.push(entryOf(mark))
            continue
          }
          const [row] = await tx
            .select(columns)
            .from(seenMarks)
            .where(at(personId, mark.journal))
            .for('update')
          const after = grown(row, mark)
          if (after === null) continue
          await tx
            .update(seenMarks)
            .set({ upTo: after.upTo, alone: encodeAlone(after) })
            .where(at(personId, mark.journal))
          changes.push(entryOf(after))
        }
        return changes
      }),
    async of(personId) {
      try {
        const rows = await db
          .select(columns)
          .from(seenMarks)
          .where(eq(seenMarks.personId, personId))
          .orderBy(asc(seenMarks.journal))
        return ok(rows.map(toMark))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    forget: (personId, journals) =>
      withIndex(personId, async (tx) => {
        const changes: ChangeInput[] = []
        for (const journal of journals) {
          const gone = await tx
            .delete(seenMarks)
            .where(at(personId, journal))
            .returning({ journal: seenMarks.journal })
          if (gone.length > 0) changes.push(goneEntry(journal))
        }
        return changes
      }),
  }
}
