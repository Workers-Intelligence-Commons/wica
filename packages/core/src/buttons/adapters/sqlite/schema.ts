import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'

/** The buttons of people (ADR 0091). */
export const ownButtons = sqliteTable(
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
    madeAt: integer('made_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    index('own_buttons_person').on(t.personId, t.madeAt),
    index('own_buttons_room').on(t.room),
  ],
)
