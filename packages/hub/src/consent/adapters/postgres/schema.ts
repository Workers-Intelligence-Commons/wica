import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

// Every answer stays, so the hub can show which version of a text a person accepted and when.
export const consentEvents = pgTable('consent_events', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  personId: text('person_id').notNull(),
  consentId: text('consent_id').notNull(),
  kind: text('kind', { enum: ['accept', 'withdraw'] }).notNull(),
  /** The accepted version; `null` for a withdrawal. */
  version: text('version'),
  at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
})

export const contributions = pgTable('contributions', {
  conversationId: text('conversation_id').primaryKey(),
  personId: text('person_id').notNull(),
  version: text('version').notNull(),
  contributedAt: timestamp('contributed_at', { withTimezone: true, mode: 'date' }).notNull(),
})
