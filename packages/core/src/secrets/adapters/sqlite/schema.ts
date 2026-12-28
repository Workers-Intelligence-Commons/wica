import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'
import { organizations } from '../../../orgs/adapters/sqlite/schema.ts'

export const secrets = sqliteTable('secrets', {
  /** Owner and name together, from `secretId`. */
  id: text('id').primaryKey(),
  /** Who it belongs to: a person, an organization, or the instance when neither is named. */
  ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
  ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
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
