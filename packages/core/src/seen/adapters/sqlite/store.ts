import { and, asc, eq } from 'drizzle-orm'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { fail, ok } from '../../../result.ts'
import type { SqliteSyncDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn, SyncStorageFailure } from '../../../sync/port.ts'
import type { Result } from '../../../result.ts'
import type { SeenStore, StorageUnavailable } from '../../port.ts'
import { encodeAlone, entryOf, goneEntry, grown, onePerJournal, roomOf, toMark } from '../rows.ts'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { seenMarks } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

const at = (personId: string, journal: string) =>
  and(eq(seenMarks.personId, personId), eq(seenMarks.journal, journal))

type Tx = Parameters<Parameters<SqliteSyncDatabase['transaction']>[0]>[0]

/**
 * What people have seen, on SQLite with a synchronous driver, which Durable Objects and bun:sqlite
 * give: it lives beside the person's index stream. `changed` wakes the readers of a stream.
 */
export function sqliteSeenStore(
  db: SqliteSyncDatabase,
  logOn: SyncLogOn<SqliteSyncDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): SeenStore {
  const columns = { journal: seenMarks.journal, upTo: seenMarks.upTo, alone: seenMarks.alone }

  /**
   * Runs `work` and appends the changes it gives to the person's index, in one transaction. A
   * failed append is known only once the transaction committed, so `undo` then restores what `work`
   * changed.
   */
  async function withIndex(
    personId: string,
    work: (tx: Tx) => readonly ChangeInput[],
    undo: () => void = () => {},
  ) {
    const stream = indexStream(personId)
    let appended: Promise<Result<unknown, SyncStorageFailure>> | undefined
    try {
      db.transaction((tx) => {
        const changes = work(tx)
        // The append writes before its promise settles, so it commits with the rows.
        if (changes.length > 0) appended = logOn(tx).append(stream, changes)
      })
      if (appended === undefined) return ok(undefined)
      const written = await appended
      if (!written.ok) {
        undo()
        return unavailable(written.failure.cause)
      }
    } catch (cause) {
      return unavailable(cause)
    }
    await changed(stream)
    return ok(undefined)
  }

  return {
    mark(personId, marks) {
      const undo: (() => void)[] = []
      const work = (tx: Tx) =>
        onePerJournal(marks).flatMap((mark) => {
          const row = tx.select(columns).from(seenMarks).where(at(personId, mark.journal)).get()
          const after = grown(row, mark)
          if (after === null) return []
          undo.push(() =>
            row === undefined
              ? db.delete(seenMarks).where(at(personId, mark.journal)).run()
              : db.update(seenMarks).set(row).where(at(personId, mark.journal)).run(),
          )
          const room = tx
            .select({ id: rooms.id })
            .from(rooms)
            .where(eq(rooms.id, roomOf(after.journal)))
            .get()
          const kept = { upTo: after.upTo, alone: encodeAlone(after) }
          tx.insert(seenMarks)
            .values({
              personId,
              roomId: room?.id ?? null,
              journal: after.journal,
              ...kept,
            })
            .onConflictDoUpdate({ target: [seenMarks.personId, seenMarks.journal], set: kept })
            .run()
          return [entryOf(after)]
        })
      return withIndex(personId, work, () => {
        for (const back of undo) back()
      })
    },
    async of(personId) {
      try {
        const rows = db
          .select(columns)
          .from(seenMarks)
          .where(eq(seenMarks.personId, personId))
          .orderBy(asc(seenMarks.journal))
          .all()
        return ok(rows.map(toMark))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    forget: (personId, journals) =>
      withIndex(personId, (tx) =>
        journals.flatMap((journal) =>
          tx
            .delete(seenMarks)
            .where(at(personId, journal))
            .returning({ journal: seenMarks.journal })
            .all()
            .map((row) => goneEntry(row.journal)),
        ),
      ),
  }
}
