import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const skills = sqliteTable(
  'skills',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull(),
    /** `person:<id>`, `organization:<id>` or `instance`. */
    ownerKey: text('owner_key').notNull(),
    /** `private`, `organization:<id>` or `instance`. */
    visibilityKey: text('visibility_key').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('skills_owner_name').on(t.ownerKey, t.name),
    index('skills_visibility').on(t.visibilityKey),
  ],
)
