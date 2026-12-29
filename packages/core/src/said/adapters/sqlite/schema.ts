import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'

/** The messages of conversations as a search reads them (ADR 0090), which go with their room. */
export const saidMessages = sqliteTable(
  'said_messages',
  {
    journal: text('journal').notNull(),
    item: text('item').notNull(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    /** An ISO 8601 date, whose order as text is that of time. */
    at: text('at').notNull(),
    author: text('author', { enum: ['person', 'answer', 'agent'] }).notNull(),
    /** The person or the agent it is from, when the room alone does not say it. */
    sender: text('sender'),
    words: text('words').notNull(),
    /** The same words without case nor accents, which the search compares. */
    folded: text('folded').notNull(),
  },
  (t) => [primaryKey({ columns: [t.journal, t.item] }), index('said_messages_room').on(t.roomId)],
)

/** How far each journal was read. */
export const saidJournals = sqliteTable(
  'said_journals',
  {
    journal: text('journal').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    upTo: integer('up_to').notNull(),
  },
  (t) => [index('said_journals_room').on(t.roomId)],
)
