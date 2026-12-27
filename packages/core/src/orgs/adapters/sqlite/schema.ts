import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { ROLES } from '../../port.ts'

export const organizations = sqliteTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

export const memberships = sqliteTable(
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

export const instanceAdmins = sqliteTable('instance_admins', {
  personId: text('person_id').primaryKey(),
})

/**
 * The roles that end by themselves (ADR 0056), over the lasting ones, which stay as they are: at
 * `until`, the lasting role applies again.
 */
export const temporaryRoles = sqliteTable(
  'temporary_roles',
  {
    /** The organization, or the empty text for the administrators of the instance. */
    organizationId: text('organization_id').notNull(),
    personId: text('person_id').notNull(),
    /** `none` for a role taken away. */
    role: text('role', { enum: [...ROLES, 'administrator', 'none'] }).notNull(),
    until: integer('until', { mode: 'timestamp_ms' }).notNull(),
    /** When it was set: of those that have not ended, the last one set applies. */
    setAt: integer('set_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.personId, t.until] })],
)

/**
 * The setup tokens of an instance without an administrator (ADR 0040), by the hash of their
 * value: one unused at most, and each used once.
 */
export const setupTokens = sqliteTable('setup_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
  usedBy: text('used_by'),
})

export const directoryGroups = sqliteTable('directory_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
})

export const directoryGroupMembers = sqliteTable(
  'directory_group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => directoryGroups.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.personId] })],
)
