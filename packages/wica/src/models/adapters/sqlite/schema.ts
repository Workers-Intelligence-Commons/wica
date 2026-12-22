import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * A sign-in to a provider of models, the person's answer to its prompt, and how it ended, kept until
 * it expires.
 */
export const modelSignIns = sqliteTable('model_sign_ins', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  provider: text('provider').notNull(),
  personId: text('person_id').notNull(),
  waiting: integer('waiting', { mode: 'boolean' }).notNull(),
  answer: text('answer'),
  /** How it ended, once it did: the page the browser comes back to reads it. */
  ended: text('ended'),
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

/** The model servers an owner added (ADR 0049). */
export const modelServers = sqliteTable('model_servers', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
  api: text('api').notNull(),
  machineId: text('machine_id'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

/** The model an owner uses by default, with its thinking level (ADR 0065): one row per owner. */
export const modelDefaults = sqliteTable('model_defaults', {
  ownerKey: text('owner_key').primaryKey(),
  model: text('model').notNull(),
  /** `null` leaves the level to the provider. */
  reasoning: text('reasoning'),
})
