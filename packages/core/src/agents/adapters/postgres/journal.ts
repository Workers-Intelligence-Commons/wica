import {
  type Item,
  JournalConflict,
  JournalFailed,
  type PromiseJournal,
} from '@workers-intelligence-commons/harness'
import { conversationStream, journalOf } from '@workers-intelligence-commons/wica-client/protocol'
import { and, eq, sql } from 'drizzle-orm'
import type { PostgresDatabase } from '../../../storage.ts'
import type { SyncLogOn } from '../../../sync/port.ts'
import { itemChanges, itemsOf, withMeta } from '../journal-entries.ts'
import { agentJournals } from './schema.ts'

const failed = (what: string, cause: unknown) =>
  new JournalFailed({ message: `could not ${what} the journal: ${String(cause)}` })

/**
 * The journals of the conversations on Postgres. A conversation's journal is its sync stream:
 * each item is an entry keyed by its identifier. A table keeps the last item of each journal; the
 * conditional append moves it and appends to the log in one transaction. `changed` wakes the
 * stream's readers after a write.
 */
export function postgresJournal(
  db: PostgresDatabase,
  logOn: SyncLogOn<PostgresDatabase>,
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
      try {
        await db.transaction(async (tx) => {
          // Moving the head only from `expectedLast` locks its row, so two appends cannot both win.
          const [moved] =
            expectedLast === null
              ? await tx
                  .insert(agentJournals)
                  .values({
                    conversationId,
                    roomId: journalOf(conversationId).conversationId,
                    lastId: last.id,
                    count: items.length,
                  })
                  .onConflictDoNothing()
                  .returning({ count: agentJournals.count })
              : await tx
                  .update(agentJournals)
                  .set({ lastId: last.id, count: sqlCount(items.length) })
                  .where(
                    and(
                      eq(agentJournals.conversationId, conversationId),
                      eq(agentJournals.lastId, expectedLast),
                    ),
                  )
                  .returning({ count: agentJournals.count })
          if (moved === undefined) throw new JournalConflict({ conversationId, expectedLast })
          const appended = await logOn(tx).append(
            stream,
            itemChanges(items, moved.count - items.length),
          )
          if (!appended.ok) throw failed('append to', appended.failure.cause)
        })
      } catch (error) {
        if (error instanceof JournalConflict || error instanceof JournalFailed) throw error
        throw failed('append to', error)
      }
      await changed(stream)
    },

    async setMeta(conversationId, itemId, meta) {
      const stream = conversationStream(conversationId)
      const snapshot = await log.snapshot(stream)
      if (!snapshot.ok) throw failed('read', snapshot.failure.cause)
      const change = withMeta(snapshot.value.entries, itemId, meta)
      if (change === null) {
        throw new JournalFailed({ message: `No item ${itemId} in ${conversationId}.` })
      }
      const result = await log.append(stream, [change])
      if (!result.ok) throw failed('write', result.failure.cause)
      await changed(stream)
    },
  }
}

const sqlCount = (added: number) => sql`${agentJournals.count} + ${added}`
