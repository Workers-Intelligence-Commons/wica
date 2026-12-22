// What the Postgres and SQLite adapters of the notes share: how a row becomes a note.

import type { Note, NoteHead, NoteRoot } from '../port.ts'

export type NoteRow = {
  readonly rootKey: string
  readonly path: string
  readonly text: string
  readonly links: string
  readonly version: number
  readonly updatedAt: Date
}

/** The root a stored key names, as `rootKey` wrote it. */
export function rootOfKey(key: string): NoteRoot {
  if (key === 'instance') return { kind: 'instance' }
  const at = key.indexOf(':')
  const kind = key.slice(0, at) as 'agent' | 'person' | 'organization'
  return { kind, id: key.slice(at + 1) }
}

export const toNote = (row: NoteRow): Note => ({
  root: rootOfKey(row.rootKey),
  path: row.path,
  text: row.text,
  links: JSON.parse(row.links) as string[],
  version: row.version,
  updatedAt: row.updatedAt,
})

export const toHead = (row: Omit<NoteRow, 'text'> & { readonly size: number }): NoteHead => ({
  root: rootOfKey(row.rootKey),
  path: row.path,
  links: JSON.parse(row.links) as string[],
  version: row.version,
  updatedAt: row.updatedAt,
  size: Number(row.size),
})
