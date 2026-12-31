import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { people } from '../../../auth/adapters/sqlite/schema.ts'

/** The links that give a copy of a Wicamarade (ADR 0109). */
export const gifts = sqliteTable(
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
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('gifts_room').on(t.roomId), index('gifts_made_by').on(t.madeBy)],
)
