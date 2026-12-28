import {
  type Item,
  JournalConflict,
  JournalFailed,
  type PromiseJournal,
} from '@workers-intelligence-commons/harness'
import { conversationStream, journalOf } from '@workers-intelligence-commons/wica-client/protocol'
import { and, eq } from 'drizzle-orm'
import type { SqliteSyncDatabase } from '../../../storage.ts'
import type { SyncLogOn } from '../../../sync/port.ts'
import { itemChanges, itemsOf, withMeta } from '../journal-entries.ts'
import { agentJournals } from './schema.ts'

const failed = (what: string, cause: unknown) =>
  new JournalFailed({ message: `could not ${what} the journal: ${String(cause)}` })

/**
 * The journals of the conversations on SQLite with a synchronous driver. A conversation's journal
 * is its sync stream: each item is an entry keyed by its identifier. A table keeps the last item
 * of each journal, which a conditional append compares in the same transaction as the log.
 * `changed` wakes the stream's readers after a write.
 */
export function sqliteJournal(
  db: SqliteSyncDatabase,
  logOn: SyncLogOn<SqliteSyncDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): PromiseJournal {
  const log = logOn(db)
  return {
    async read(conversationId) {
      const snapshot = await log.snapshot(conversationStream(conversationId))
      if (!snapshot.ok) throw failed('read', snapshot.failure.cause)
      return itemsOf(snapshot.value.entries)
    },

    async append(conversationId, expectedLast, items) {
      if (items.length === 0) return
      const stream = conversationStream(conversationId)
      const last = items.at(-1) as Item
      let appended: ReturnType<ReturnType<typeof logOn>['append']> | undefined
      let previous: { lastId: string; count: number } | undefined
      try {
        db.transaction((tx) => {
          const head = tx
            .select()
            .from(agentJournals)
            .where(eq(agentJournals.conversationId, conversationId))
            .get()
          if ((head?.lastId ?? null) !== expectedLast) {
            throw new JournalConflict({ conversationId, expectedLast })
          }
          previous = head
          const before = head?.count ?? 0
          if (head === undefined) {
            tx.insert(agentJournals)
              .values({
                conversationId,
                roomId: journalOf(conversationId).conversationId,
                lastId: last.id,
                count: items.length,
              })
              .run()
          } else {
            tx.update(agentJournals)
              .set({ lastId: last.id, count: before + items.length })
              .where(eq(agentJournals.conversationId, conversationId))
              .run()
          }
          // On a synchronous driver the log writes before its promise settles.
          appended = logOn(tx).append(stream, itemChanges(items, before))
        })
      } catch (error) {
        if (error instanceof JournalConflict) throw error
        throw failed('append to', error)
      }
      const result = await appended
      if (result !== undefined && !result.ok) {
        // The head moved without its items: it goes back, so the journal stays as it was.
        const moved = and(
          eq(agentJournals.conversationId, conversationId),
          eq(agentJournals.lastId, last.id),
        )
        if (previous === undefined) db.delete(agentJournals).where(moved).run()
        else db.update(agentJournals).set(previous).where(moved).run()
        throw failed('append to', result.failure.cause)
      }
      await changed(stream)
    },

    async setMeta(conversationId, itemId, meta) {
      const stream = conversationStream(conversationId)
      const snapshot = await log.snapshot(stream)
      if (!snapshot.ok) throw failed('read', snapshot.failure.cause)
      const change = withMeta(snapshot.value.entries, itemId, meta)
      if (change === null)
        throw new JournalFailed({ message: `No item ${itemId} in ${conversationId}.` })
      const result = await log.append(stream, [change])
      if (!result.ok) throw failed('write', result.failure.cause)
      await changed(stream)
    },
  }
}
