import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const healthProbes = pgTable('health_probes', {
  id: text('id').primaryKey(),
  checkedAt: timestamp('checked_at', { withTimezone: true, mode: 'date' }).notNull(),
  count: integer('count').notNull(),
})
