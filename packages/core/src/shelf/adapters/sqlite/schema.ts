import { accessColumns, accessKeys } from '../../../authz/adapters/sqlite/schema.ts'
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type { ThingKind, Writer } from '../../port.ts'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'

/** What is kept in each room (ADR 0073): texts, pages, files and the folders that hold them. */
export const shelfThings = sqliteTable(
  'shelf_things',
  {
    id: text('id').primaryKey(),
    room: text('room')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ThingKind>().notNull(),
    name: text('name').notNull(),
    folder: text('folder').references((): AnySQLiteColumn => shelfThings.id, {
      onDelete: 'set null',
    }),
    source: text('source'),
    fileId: text('file_id'),
    mediaType: text('media_type'),
    size: integer('size'),
    revision: integer('revision').notNull(),
    version: integer('version').notNull(),
    by: text('by').$type<Writer>().notNull(),
    askedBy: text('asked_by', { mode: 'json' }).$type<readonly string[]>(),
    excerpt: text('excerpt').notNull(),
    body: text('body'),
    data: text('data'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    takenAt: integer('taken_at', { mode: 'timestamp_ms' }),
    openedAt: integer('opened_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('shelf_things_room').on(t.room),
    index('shelf_things_taken').on(t.takenAt),
    uniqueIndex('shelf_things_source').on(t.room, t.source),
  ],
)

/** The versions of each text of a shelf, the current one included. */
export const shelfVersions = sqliteTable(
  'shelf_versions',
  {
    thing: text('thing')
      .notNull()
      .references(() => shelfThings.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    text: text('text').notNull(),
    by: text('by').$type<Writer>().notNull(),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.thing, t.version] })],
)

/**
 * The names of the saves each text took, so that one sent twice counts once. They stay when the
 * version a save made leaves the history.
 */
export const shelfSaves = sqliteTable(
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
export const shelfFolders = sqliteTable('shelf_folders', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
})

/** Who each folder of a shelf is shared with (ADR 0082). */
export const shelfFolderAccess = sqliteTable(
  'shelf_folder_access',
  {
    folderId: text('folder_id')
      .notNull()
      .references(() => shelfFolders.id, { onDelete: 'cascade' }),
    ...accessColumns(),
  },
  (t) => accessKeys('shelf_folder_access', t.folderId, t),
)
