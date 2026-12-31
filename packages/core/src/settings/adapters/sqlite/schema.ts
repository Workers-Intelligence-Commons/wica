import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** The settings of the instance (ADR 0080), one row for each, whose secrets are kept as secrets. */
export const settings = sqliteTable('settings', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
  version: text('version').notNull(),
})
