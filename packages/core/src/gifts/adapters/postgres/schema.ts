import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { rooms } from '../../../agents/adapters/postgres/schema.ts'
import { people } from '../../../auth/adapters/postgres/schema.ts'

/** The links that give a copy of a Wicamarade (ADR 0109). */
export const gifts = pgTable(
  'gifts',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    madeBy: text('made_by')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    /** What leaves with it, as JSON, fixed when the link is made. */
    parts: text('parts').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [index('gifts_room').on(t.roomId), index('gifts_made_by').on(t.madeBy)],
)
