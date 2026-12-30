import { and, asc, eq, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fail, ok } from '../../../result.ts'
import { holds, type PostgresDatabase } from '../../../storage.ts'
import type { NoteReader, NoteRoot, NoteStore, StorageUnavailable } from '../../port.ts'
import { type NoteRow, type RootColumns, readPath, rootColumns, toHead, toNote } from '../rows.ts'
import { noteReads, notes } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

/** The note at `path` of the root its columns name. */
const at = (root: RootColumns, path: string) => and(holds(notes, root), eq(notes.path, path))

/** What `reader` read of the note at `path` of `root`. */
const read = (reader: NoteReader, root: NoteRoot, path: string) =>
  and(
    eq(noteReads.reader, reader.room),
    holds(noteReads, rootColumns(root)),
    eq(noteReads.path, readPath(reader, path)),
  )

/** The notes, as another note of the same statement. */
const taken = alias(notes, 'taken')

export function postgresNoteStore(db: PostgresDatabase): NoteStore {
  const rowOf = async (key: RootColumns, path: string): Promise<NoteRow | null> =>
    ((await db.select().from(notes).where(at(key, path)))[0] as NoteRow | undefined) ?? null

  return {
    async read(root, path) {
      try {
        const row = await rowOf(rootColumns(root), path)
        return ok(row === null ? null : toNote(row))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async list(root, prefix) {
      try {
        const rows = await db
          .select({
            roomId: notes.roomId,
            personId: notes.personId,
            organizationId: notes.organizationId,
            path: notes.path,
            links: notes.links,
            askedBy: notes.askedBy,
            version: notes.version,
            updatedAt: notes.updatedAt,
            size: sql<number>`length(${notes.text})`,
          })
          .from(notes)
          .where(
            and(
              holds(notes, rootColumns(root)),
              // A prefix compared as it is, so that no character of it is a pattern.
              sql`substr(${notes.path}, 1, ${prefix.length}) = ${prefix}`,
            ),
          )
          .orderBy(asc(notes.path))
        return ok(rows.map((row) => toHead(row as Parameters<typeof toHead>[0])))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async write(note, expected, when) {
      const key = rootColumns(note.root)
      const links = JSON.stringify(note.links)
      const askedBy = note.askedBy === null ? null : JSON.stringify(note.askedBy)
      try {
        const rows =
          expected === null
            ? await db
                .insert(notes)
                .values({
                  ...key,
                  path: note.path,
                  text: note.text,
                  links,
                  askedBy,
                  version: 1,
                  updatedAt: when,
                })
                .onConflictDoNothing()
                .returning()
            : await db
                .update(notes)
                .set({ text: note.text, links, askedBy, version: expected + 1, updatedAt: when })
                .where(and(at(key, note.path), eq(notes.version, expected)))
                .returning()
        const [written] = rows
        if (written) return ok(toNote(written as NoteRow))
        const current = await rowOf(key, note.path)
        return fail({ _tag: 'Stale', path: note.path, current: current?.version ?? null })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async move(root, from, to, expected, when) {
      const key = rootColumns(root)
      try {
        const moved = await db
          .update(notes)
          .set({ path: to, version: expected + 1, updatedAt: when })
          .where(
            and(
              at(key, from),
              eq(notes.version, expected),
              notExists(
                db
                  .select({ path: taken.path })
                  .from(taken)
                  .where(and(holds(taken, key), eq(taken.path, to))),
              ),
            ),
          )
          .returning()
        if (moved[0]) return ok(toNote(moved[0] as NoteRow))
        if ((await rowOf(key, to)) !== null) return fail({ _tag: 'PathTaken', path: to })
        const current = await rowOf(key, from)
        return fail({ _tag: 'Stale', path: from, current: current?.version ?? null })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async remove(root, path) {
      try {
        const rows = await db
          .delete(notes)
          .where(at(rootColumns(root), path))
          .returning({ path: notes.path })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async markRead(reader, root, path, version) {
      try {
        const columns = rootColumns(root)
        const added = await db
          .insert(noteReads)
          .values({ reader: reader.room, ...columns, path: readPath(reader, path), version })
          .onConflictDoNothing()
          .returning({ path: noteReads.path })
        if (added.length === 0)
          await db
            .update(noteReads)
            .set({ version })
            .where(read(reader, root, path))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async readVersion(reader, root, path) {
      try {
        const [row] = await db
          .select({ version: noteReads.version })
          .from(noteReads)
          .where(read(reader, root, path))
        return ok(row?.version ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
