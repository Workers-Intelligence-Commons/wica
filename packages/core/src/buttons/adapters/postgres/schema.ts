import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { people } from '../../../auth/adapters/postgres/schema.ts'

/** The buttons of people (ADR 0100). */
export const ownButtons = pgTable(
  'own_buttons',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    /** The room its request goes to, which another database may hold. */
    room: text('room').notNull(),
    name: text('name').notNull(),
    text: text('text').notNull(),
    madeAt: timestamp('made_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [
    index('own_buttons_person').on(t.personId, t.madeAt),
    index('own_buttons_room').on(t.room),
  ],
)
