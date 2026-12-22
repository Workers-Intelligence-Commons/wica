import { integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

/** The notes of every root (ADR 0058). */
export const notes = pgTable(
  'notes',
  {
    /** `agent:<id>`, `person:<id>`, `organization:<id>` or `instance`. */
    rootKey: text('root_key').notNull(),
    path: text('path').notNull(),
    text: text('text').notNull(),
    /** A JSON list of what the note is linked to. */
    links: text('links').notNull(),
    version: integer('version').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.rootKey, t.path] })],
)

/** The version of each note each conversation last read or wrote. */
export const noteReads = pgTable(
  'note_reads',
  {
    reader: text('reader').notNull(),
    rootKey: text('root_key').notNull(),
    path: text('path').notNull(),
    version: integer('version').notNull(),
  },
  (t) => [primaryKey({ columns: [t.reader, t.rootKey, t.path] })],
)
