import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** A sign-in to a provider of models in progress, and the person's answer to its prompt. */
export const modelSignIns = sqliteTable('model_sign_ins', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  provider: text('provider').notNull(),
  personId: text('person_id').notNull(),
  waiting: integer('waiting', { mode: 'boolean' }).notNull(),
  answer: text('answer'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
})

/** The owners warned about a provider's subscription, once each. */
export const modelWarnings = sqliteTable(
  'model_warnings',
  {
    ownerKey: text('owner_key').notNull(),
    provider: text('provider').notNull(),
    warnedAt: integer('warned_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerKey, t.provider] })],
)

/** The identifier of this installation that providers ask of a sign-in: one row, under `key`. */
export const modelInstallation = sqliteTable('model_installation', {
  key: text('key').primaryKey(),
  id: text('id').notNull(),
})
