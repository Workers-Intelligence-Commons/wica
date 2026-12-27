import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// Every answer stays, so Wica can show which version of a text a person accepted and when.
export const consentEvents = sqliteTable('consent_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  personId: text('person_id').notNull(),
  consentId: text('consent_id').notNull(),
  version: text('version').notNull(),
  at: integer('at', { mode: 'timestamp_ms' }).notNull(),
})
