import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** The rules on tool calls of the instance and of each organization (ADR 0040), as JSON text. */
export const permissionRules = sqliteTable('permission_rules', {
  /** The owner key of the level: `instance` or `organization:<id>`. */
  level: text('level').primaryKey(),
  rules: text('rules').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})
