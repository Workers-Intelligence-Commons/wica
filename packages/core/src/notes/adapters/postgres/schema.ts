import { index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { people } from '../../../auth/adapters/postgres/schema.ts'
import { organizations } from '../../../orgs/adapters/postgres/schema.ts'
import { rooms } from '../../../agents/adapters/postgres/schema.ts'
import { distinct } from '../../../storage.ts'

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

/** The notes of every root (ADR 0058). */
export const notes = pgTable(
  'notes',
  {
    /** Whose notes they are: an agent's, a person's, an organization's, or the instance's with none. */
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'cascade' }),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    path: text('path').notNull(),
    text: text('text').notNull(),
    /** A JSON list of what the note is linked to. */
    links: text('links').notNull(),
    /** A JSON list of the people, other than its owner, the text comes from (ADR 0082). */
    askedBy: text('asked_by'),
    version: integer('version').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('notes_one').on(...distinct(t.roomId, t.personId, t.organizationId), t.path),
    index('notes_room').on(t.roomId),
  ],
)

/**
 * The version of each note each version of a conversation last read or wrote. `reader` is the
 * conversation, and `path` also says which of its versions (`readPath`).
 */
export const noteReads = pgTable(
  'note_reads',
  {
    reader: text('reader')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'cascade' }),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    path: text('path').notNull(),
    version: integer('version').notNull(),
  },
  (t) => [
    uniqueIndex('note_reads_one').on(
      t.reader,
      ...distinct(t.roomId, t.personId, t.organizationId),
      t.path,
    ),
    index('note_reads_room').on(t.roomId),
  ],
)
