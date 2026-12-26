import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** What each person has seen of each journal (ADR 0075). */
export const seenMarks = sqliteTable(
  'seen_marks',
  {
    personId: text('person_id').notNull(),
    journal: text('journal').notNull(),
    /** Every item up to this place was seen, the first one at 1. */
    upTo: integer('up_to').notNull(),
    /** A JSON list of the places seen beyond it. */
    alone: text('alone').notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.journal] })],
)
