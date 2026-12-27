import { boolean, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

/**
 * A sign-in to a provider of models, the person's answer to its prompt, and how it ended, kept until
 * it expires.
 */
export const modelSignIns = pgTable('model_sign_ins', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  provider: text('provider').notNull(),
  personId: text('person_id').notNull(),
  waiting: boolean('waiting').notNull(),
  answer: text('answer'),
  /** How it ended, once it did: the page the browser comes back to reads it. */
  ended: text('ended'),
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

/** The model servers an owner added (ADR 0049). */
export const modelServers = pgTable('model_servers', {
  id: text('id').primaryKey(),
  ownerKey: text('owner_key').notNull(),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
  api: text('api').notNull(),
  machineId: text('machine_id'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
})

/** The model an owner uses by default, with its thinking level (ADR 0065): one row per owner. */
export const modelDefaults = pgTable('model_defaults', {
  ownerKey: text('owner_key').primaryKey(),
  model: text('model').notNull(),
  /** `null` leaves the level to the provider. */
  reasoning: text('reasoning'),
})
