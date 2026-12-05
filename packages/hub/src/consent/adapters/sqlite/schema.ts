import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// Every answer stays, so the hub can show which version of a text a person accepted and when.
export const consentEvents = sqliteTable('consent_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  personId: text('person_id').notNull(),
  consentId: text('consent_id').notNull(),
  kind: text('kind', { enum: ['accept', 'withdraw'] }).notNull(),
  /** The accepted version; `null` for a withdrawal. */
  version: text('version'),
  at: integer('at', { mode: 'timestamp_ms' }).notNull(),
})

export const contributions = sqliteTable('contributions', {
  conversationId: text('conversation_id').primaryKey(),
  personId: text('person_id').notNull(),
  version: text('version').notNull(),
  contributedAt: integer('contributed_at', { mode: 'timestamp_ms' }).notNull(),
})
