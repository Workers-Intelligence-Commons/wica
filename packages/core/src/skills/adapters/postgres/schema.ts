import { accessColumns, accessKeys } from '../../../authz/adapters/postgres/schema.ts'
import { check, index, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { people } from '../../../auth/adapters/postgres/schema.ts'
import { organizations } from '../../../orgs/adapters/postgres/schema.ts'
import { distinct, oneAtMost } from '../../../storage.ts'

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const skills = pgTable(
  'skills',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull(),
    /** Who it belongs to: a person, an organization, or the instance when neither is named. */
    ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
    ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    /** `private`, `organization:<id>` or `instance`. */
    createdBy: text('created_by').references(() => people.id, { onDelete: 'set null' }),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('skills_owner_name').on(
      ...distinct(t.ownerPersonId, t.ownerOrganizationId),
      t.name,
    ),
    index('skills_owner_person').on(t.ownerPersonId),
    index('skills_owner_organization').on(t.ownerOrganizationId),
    check('skills_one_owner', oneAtMost(t.ownerPersonId, t.ownerOrganizationId)),
  ],
)

/** Who each skill is shared with (ADR 0082). */
export const skillAccess = pgTable(
  'skill_access',
  {
    skillId: text('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    ...accessColumns(),
  },
  (t) => accessKeys('skill_access', t.skillId, t),
)
