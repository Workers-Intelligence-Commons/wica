// What the Postgres and SQLite adapters of the notes share: how a row becomes a note.

import type { Note, NoteHead, NoteReader, NoteRoot } from '../port.ts'

/** The columns that name a root, none of them for the instance's. */
export type RootColumns = {
  readonly roomId: string | null
  readonly personId: string | null
  readonly organizationId: string | null
}

export const rootColumns = (root: NoteRoot): RootColumns => ({
  roomId: root.kind === 'agent' ? root.id : null,
  personId: root.kind === 'person' ? root.id : null,
  organizationId: root.kind === 'organization' ? root.id : null,
})

/**
 * How the row of what a version of a conversation read names the note: `path`, after the number of
 * the version for any but the first. The path of a note never starts with `/`, so the two never
 * meet.
 */
export const readPath = ({ branch }: NoteReader, path: string): string =>
  branch === 0 ? path : `/${branch}/${path}`

export type NoteRow = RootColumns & {
  readonly path: string
  readonly text: string
  readonly links: string
  readonly askedBy: string | null
  readonly version: number
  readonly updatedAt: Date
}

const rootOf = ({ roomId, personId, organizationId }: RootColumns): NoteRoot => {
  if (roomId !== null) return { kind: 'agent', id: roomId }
  if (personId !== null) return { kind: 'person', id: personId }
  return organizationId === null
    ? { kind: 'instance' }
    : { kind: 'organization', id: organizationId }
}

export const toNote = (row: NoteRow): Note => ({
  root: rootOf(row),
  path: row.path,
  text: row.text,
  links: JSON.parse(row.links) as string[],
  askedBy: row.askedBy === null ? null : (JSON.parse(row.askedBy) as string[]),
  version: row.version,
  updatedAt: row.updatedAt,
})

export const toHead = (row: Omit<NoteRow, 'text'> & { readonly size: number }): NoteHead => ({
  root: rootOf(row),
  path: row.path,
  links: JSON.parse(row.links) as string[],
  askedBy: row.askedBy === null ? null : (JSON.parse(row.askedBy) as string[]),
  version: row.version,
  updatedAt: row.updatedAt,
  size: Number(row.size),
})
