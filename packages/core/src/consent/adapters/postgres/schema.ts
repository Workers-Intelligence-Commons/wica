import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { people } from '../../../auth/adapters/postgres/schema.ts'

// Every answer stays, so Wica can show which version of a text a person accepted and when.
export const consentEvents = pgTable('consent_events', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  personId: text('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
  consentId: text('consent_id').notNull(),
  version: text('version').notNull(),
  at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
})
