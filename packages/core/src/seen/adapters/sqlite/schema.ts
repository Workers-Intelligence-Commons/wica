import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'

/** What each person has seen of each journal (ADR 0075). */
export const seenMarks = sqliteTable(
  'seen_marks',
  {
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    /** The room it is about; `null` for a room of someone else's that another database holds. */
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'cascade' }),
    journal: text('journal').notNull(),
    /** Every item up to this place was seen, the first one at 1. */
    upTo: integer('up_to').notNull(),
    /** A JSON list of the places seen beyond it. */
    alone: text('alone').notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.journal] }), index('seen_marks_room').on(t.roomId)],
)

/** The room `id` where this database holds it, `null` elsewhere: what a mark's room is. */
export const roomHere = (id: string) =>
  sql<string | null>`(select ${rooms.id} from ${rooms} where ${rooms.id} = ${id})`
