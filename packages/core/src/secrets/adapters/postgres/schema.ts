import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const secrets = pgTable('secrets', {
  /** Owner and name together, from `secretId`. */
  id: text('id').primaryKey(),
  ownerKind: text('owner_kind').notNull(),
  /** `null` for the instance. */
  ownerId: text('owner_id'),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  nonce: text('nonce').notNull(),
  ciphertext: text('ciphertext').notNull(),
  wrappedKey: text('wrapped_key').notNull(),
  masterKeyId: text('master_key_id').notNull(),
  version: integer('version').notNull(),
  refreshClaim: text('refresh_claim'),
  refreshClaimedUntil: timestamp('refresh_claimed_until', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull(),
})
