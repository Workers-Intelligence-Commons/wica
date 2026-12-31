import { pgTable, text } from 'drizzle-orm/pg-core'

/** The settings of the instance (ADR 0080), one row for each, whose secrets are kept as secrets. */
export const settings = pgTable('settings', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
  version: text('version').notNull(),
})
