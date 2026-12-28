import { accessColumns, accessKeys } from '../../../authz/adapters/postgres/schema.ts'
import {
  type AnyPgColumn,
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { ThingKind, Writer } from '../../port.ts'
import { rooms } from '../../../agents/adapters/postgres/schema.ts'

/** What is kept in each room (ADR 0073): texts, pages, files and the folders that hold them. */
export const shelfThings = pgTable(
  'shelf_things',
  {
    id: text('id').primaryKey(),
    room: text('room')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ThingKind>().notNull(),
    name: text('name').notNull(),
    folder: text('folder').references((): AnyPgColumn => shelfThings.id, { onDelete: 'set null' }),
    source: text('source'),
    fileId: text('file_id'),
    mediaType: text('media_type'),
    size: bigint('size', { mode: 'number' }),
    revision: integer('revision').notNull(),
    version: integer('version').notNull(),
    by: text('by').$type<Writer>().notNull(),
    askedBy: jsonb('asked_by').$type<readonly string[]>(),
    excerpt: text('excerpt').notNull(),
    body: text('body'),
    data: text('data'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull(),
    takenAt: timestamp('taken_at', { withTimezone: true, mode: 'date' }),
    openedAt: timestamp('opened_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    index('shelf_things_room').on(t.room),
    index('shelf_things_taken').on(t.takenAt),
    uniqueIndex('shelf_things_source').on(t.room, t.source),
  ],
)

/** The versions of each text of a shelf, the current one included. */
export const shelfVersions = pgTable(
  'shelf_versions',
  {
    thing: text('thing')
      .notNull()
      .references(() => shelfThings.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    text: text('text').notNull(),
    by: text('by').$type<Writer>().notNull(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.thing, t.version] })],
)

/**
 * The names of the saves each text took, so that one sent twice counts once. They stay when the
 * version a save made leaves the history.
 */
export const shelfSaves = pgTable(
  'shelf_saves',
  {
    thing: text('thing')
      .notNull()
      .references(() => shelfThings.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
  },
  (t) => [primaryKey({ columns: [t.thing, t.action] })],
)

/**
 * The folders of shelves that are shared, with the room each is in: like the rooms, they are named
 * where the accesses are, wherever the shelf itself is kept (ADR 0082).
 */
export const shelfFolders = pgTable('shelf_folders', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
})

/** Who each folder of a shelf is shared with (ADR 0082). */
export const shelfFolderAccess = pgTable(
  'shelf_folder_access',
  {
    folderId: text('folder_id')
      .notNull()
      .references(() => shelfFolders.id, { onDelete: 'cascade' }),
    ...accessColumns(),
  },
  (t) => accessKeys('shelf_folder_access', t.folderId, t),
)
