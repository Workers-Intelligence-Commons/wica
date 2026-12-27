import { pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'
import { ROLES } from '../../port.ts'

export const organizations = pgTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
})

export const memberships = pgTable(
  'memberships',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull(),
    role: text('role', { enum: ROLES }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.personId] })],
)

export const instanceAdmins = pgTable('instance_admins', {
  personId: text('person_id').primaryKey(),
})

/**
 * The roles that end by themselves (ADR 0056), over the lasting ones, which stay as they are: at
 * `until`, the lasting role applies again.
 */
export const temporaryRoles = pgTable(
  'temporary_roles',
  {
    /** The organization, or the empty text for the administrators of the instance. */
    organizationId: text('organization_id').notNull(),
    personId: text('person_id').notNull(),
    /** `none` for a role taken away. */
    role: text('role', { enum: [...ROLES, 'administrator', 'none'] }).notNull(),
    until: timestamp('until', { withTimezone: true, mode: 'date' }).notNull(),
    /** When it was set: of those that have not ended, the last one set applies. */
    setAt: timestamp('set_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.personId, t.until] })],
)

/**
 * The setup tokens of an instance without an administrator (ADR 0040), by the hash of their
 * value: one unused at most, and each used once.
 */
export const setupTokens = pgTable('setup_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true, mode: 'date' }),
  usedBy: text('used_by'),
})

export const directoryGroups = pgTable('directory_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
})

export const directoryGroupMembers = pgTable(
  'directory_group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => directoryGroups.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.personId] })],
)
