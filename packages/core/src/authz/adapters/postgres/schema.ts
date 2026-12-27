import { pgTable, text, timestamp } from 'drizzle-orm/pg-core'

/** The rules on tool calls of the instance and of each organization (ADR 0040), as JSON text. */
export const permissionRules = pgTable('permission_rules', {
  /** The owner key of the level: `instance` or `organization:<id>`. */
  level: text('level').primaryKey(),
  rules: text('rules').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull(),
})
