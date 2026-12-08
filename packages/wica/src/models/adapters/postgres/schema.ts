import { boolean, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

/** A sign-in to a provider of models in progress, and the person's answer to its prompt. */
export const modelSignIns = pgTable('model_sign_ins', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  provider: text('provider').notNull(),
  personId: text('person_id').notNull(),
  waiting: boolean('waiting').notNull(),
  answer: text('answer'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
})

/** The owners warned about a provider's subscription, once each. */
export const modelWarnings = pgTable(
  'model_warnings',
  {
    ownerKey: text('owner_key').notNull(),
    provider: text('provider').notNull(),
    warnedAt: timestamp('warned_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerKey, t.provider] })],
)

/** The identifier of this installation that providers ask of a sign-in: one row, under `key`. */
export const modelInstallation = pgTable('model_installation', {
  key: text('key').primaryKey(),
  id: text('id').notNull(),
})
