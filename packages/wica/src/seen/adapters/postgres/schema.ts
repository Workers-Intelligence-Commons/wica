import { integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'

/** What each person has seen of each journal (ADR 0072). */
export const seenMarks = pgTable(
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
