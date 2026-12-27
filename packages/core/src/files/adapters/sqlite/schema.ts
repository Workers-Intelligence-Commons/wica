import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { HERE } from '../../../settings/port.ts'
import type { FileOrigin, FileState } from '../../port.ts'

/** What Wica knows of each file it keeps (ADR 0072), whose bytes are in the store of objects. */
export const files = sqliteTable(
  'files',
  {
    id: text('id').primaryKey(),
    person: text('person').notNull(),
    conversationId: text('conversation_id').notNull(),
    origin: text('origin').$type<FileOrigin>().notNull(),
    name: text('name').notNull(),
    mediaType: text('media_type').notNull(),
    /** In bytes. */
    size: integer('size').notNull(),
    state: text('state').$type<FileState>().notNull(),
    /** The place its bytes are read from (ADR 0080). */
    place: text('place').notNull().default(HERE),
    /** Another place that holds the same bytes, while the files change place. */
    copy: text('copy'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('files_conversation').on(t.conversationId), index('files_state').on(t.state, t.id)],
)
