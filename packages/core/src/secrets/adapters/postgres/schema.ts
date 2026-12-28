import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { people } from '../../../auth/adapters/postgres/schema.ts'
import { organizations } from '../../../orgs/adapters/postgres/schema.ts'

export const secrets = pgTable('secrets', {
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
  refreshClaimedUntil: timestamp('refresh_claimed_until', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull(),
})
