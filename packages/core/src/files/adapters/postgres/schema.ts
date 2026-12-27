import { bigint, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { HERE } from '../../../settings/port.ts'
import type { FileOrigin, FileState } from '../../port.ts'

/** What Wica knows of each file it keeps (ADR 0072), whose bytes are in the store of objects. */
export const files = pgTable(
  'files',
  {
    id: text('id').primaryKey(),
    person: text('person').notNull(),
    conversationId: text('conversation_id').notNull(),
    origin: text('origin').$type<FileOrigin>().notNull(),
    name: text('name').notNull(),
    mediaType: text('media_type').notNull(),
    /** In bytes. */
    size: bigint('size', { mode: 'number' }).notNull(),
    state: text('state').$type<FileState>().notNull(),
    /** The place its bytes are read from (ADR 0080). */
    place: text('place').notNull().default(HERE),
    /** Another place that holds the same bytes, while the files change place. */
    copy: text('copy'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [index('files_conversation').on(t.conversationId), index('files_state').on(t.state, t.id)],
)
