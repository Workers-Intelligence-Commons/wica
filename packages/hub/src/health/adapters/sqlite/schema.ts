import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const healthProbes = sqliteTable('health_probes', {
  id: text('id').primaryKey(),
  checkedAt: integer('checked_at', { mode: 'timestamp_ms' }).notNull(),
  count: integer('count').notNull(),
})
