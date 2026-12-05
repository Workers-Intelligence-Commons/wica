import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const secrets = sqliteTable('secrets', {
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
  refreshClaimedUntil: integer('refresh_claimed_until', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})
