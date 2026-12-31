import { integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'

/** One row per stream that changed: its head and the last position the log no longer holds. */
export const syncStreams = pgTable('sync_streams', {
  stream: text('stream').primaryKey(),
  head: integer('head').notNull(),
  floor: integer('floor').notNull(),
})

/** The numbered changes after each stream's floor. `value` is JSON text, `null` for a delete. */
export const syncChanges = pgTable(
  'sync_changes',
  {
    stream: text('stream').notNull(),
    position: integer('position').notNull(),
    key: text('key').notNull(),
    value: text('value'),
  },
  (t) => [primaryKey({ columns: [t.stream, t.position] })],
)

/** The current entries of each stream, as JSON text, with the position that last wrote each. */
export const syncEntries = pgTable(
  'sync_entries',
  {
    stream: text('stream').notNull(),
    key: text('key').notNull(),
    position: integer('position').notNull(),
    value: text('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.stream, t.key] })],
)
