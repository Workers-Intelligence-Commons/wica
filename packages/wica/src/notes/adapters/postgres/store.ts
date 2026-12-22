import { and, asc, eq, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import { type NoteStore, rootKey, type StorageUnavailable } from '../../port.ts'
import { type NoteRow, toHead, toNote } from '../rows.ts'
import { noteReads, notes } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

/** The note at `path` of the root `key`. */
const at = (key: string, path: string) => and(eq(notes.rootKey, key), eq(notes.path, path))

export function postgresNoteStore(db: PostgresDatabase): NoteStore {
  const rowOf = async (key: string, path: string): Promise<NoteRow | null> =>
    ((await db.select().from(notes).where(at(key, path)))[0] as NoteRow | undefined) ?? null

  return {
    async read(root, path) {
      try {
        const row = await rowOf(rootKey(root), path)
        return ok(row === null ? null : toNote(row))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async list(root, prefix) {
      try {
        const rows = await db
          .select({
            rootKey: notes.rootKey,
            path: notes.path,
            links: notes.links,
            version: notes.version,
            updatedAt: notes.updatedAt,
            size: sql<number>`length(${notes.text})`,
          })
          .from(notes)
          .where(
            and(
              eq(notes.rootKey, rootKey(root)),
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
      const key = rootKey(note.root)
      const links = JSON.stringify(note.links)
      try {
        const rows =
          expected === null
            ? await db
                .insert(notes)
                .values({
                  rootKey: key,
                  path: note.path,
                  text: note.text,
                  links,
                  version: 1,
                  updatedAt: when,
                })
                .onConflictDoNothing()
                .returning()
            : await db
                .update(notes)
                .set({ text: note.text, links, version: expected + 1, updatedAt: when })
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
      const key = rootKey(root)
      try {
        const moved = await db
          .update(notes)
          .set({ path: to, version: expected + 1, updatedAt: when })
          .where(
            and(
              at(key, from),
              eq(notes.version, expected),
              sql`not exists (select 1 from ${notes} as taken where taken.root_key = ${key} and taken.path = ${to})`,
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
          .where(at(rootKey(root), path))
          .returning({ path: notes.path })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async markRead(reader, root, path, version) {
      try {
        await db
          .insert(noteReads)
          .values({ reader, rootKey: rootKey(root), path, version })
          .onConflictDoUpdate({
            target: [noteReads.reader, noteReads.rootKey, noteReads.path],
            set: { version },
          })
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
          .where(
            and(
              eq(noteReads.reader, reader),
              eq(noteReads.rootKey, rootKey(root)),
              eq(noteReads.path, path),
            ),
          )
        return ok(row?.version ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
