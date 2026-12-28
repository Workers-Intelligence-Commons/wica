import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'
import { organizations } from '../../../orgs/adapters/sqlite/schema.ts'
import { distinct, oneAtMost } from '../../../storage.ts'

/**
 * The columns every table of accesses has, beside the one that names the thing (ADR 0082). A thing is shared with a person or an organization, or with everyone when neither is named.
 */
export const accessColumns = () => ({
  personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
  organizationId: text('organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
  /** `see`, `use` or `manage`, each with what the one before it gives. */
  level: text('level', { enum: ['see', 'use', 'manage'] }).notNull(),
  givenBy: text('given_by').references(() => people.id, { onDelete: 'set null' }),
  givenAt: integer('given_at', { mode: 'timestamp_ms' }).notNull(),
  /** Whether it was given from an access of `givenBy`, with which it ends, not for the owner. */
  fromAccess: integer('from_access', { mode: 'boolean' }).notNull().default(false),
})

/**
 * One row for each of those a thing is shared with and each person who gave it, found from either
 * side. Rows whose givers are gone are never the same, so forgetting a person always works.
 */
export const accessKeys = (
  name: string,
  thing: AnySQLiteColumn,
  t: Readonly<Record<'personId' | 'organizationId' | 'level' | 'givenBy', AnySQLiteColumn>>,
  /** What else tells two rows apart, such as the link an access came by. */
  ...others: readonly AnySQLiteColumn[]
) => [
  uniqueIndex(`${name}_one`).on(
    sql`${sql.identifier(thing.name)}`,
    ...distinct(t.personId, t.organizationId),
    t.givenBy,
    ...others.map((it) => sql`coalesce(${sql.identifier(it.name)}, '')`),
  ),
  index(`${name}_person`).on(t.personId),
  index(`${name}_organization`).on(t.organizationId),
  check(`${name}_to`, oneAtMost(t.personId, t.organizationId)),
  check(`${name}_level`, sql`${sql.identifier(t.level.name)} in ('see', 'use', 'manage')`),
]

/** The rules on tool calls of the instance and of each organization (ADR 0040), as JSON text. */
export const permissionRules = sqliteTable('permission_rules', {
  /** The owner key of the level: `instance` or `organization:<id>`. */
  level: text('level').primaryKey(),
  rules: text('rules').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})
