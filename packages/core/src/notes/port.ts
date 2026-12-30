// The contract of the notes module (ADR 0058): Markdown files at paths under a root, one root for
// each agent, person and organization, and one for the instance. A note keeps a version, which a
// write names so that it never replaces a version its writer did not read.

import type { Result } from '../result.ts'

/** Whose notes a root holds. */
export type NoteRoot =
  | { readonly kind: 'agent'; readonly id: string }
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'instance' }

/** Whether both are the same root. */
export const sameRoot = (a: NoteRoot, b: NoteRoot): boolean =>
  a.kind === b.kind && (a.kind === 'instance' || a.id === (b as { readonly id: string }).id)

export type Note = {
  readonly root: NoteRoot
  /** Its place under the root, folders separated by `/`, such as `garden/receipts.md`. */
  readonly path: string
  readonly text: string
  /** What the note is linked to, such as `conversation:<id>`: a hint, never a right. */
  readonly links: readonly string[]
  /**
   * The people other than the owner of its agent whose words the text comes from, because they wrote
   * it or had the agent write it; `null` for a note from before Wica kept it (ADR 0082).
   */
  readonly askedBy: readonly string[] | null
  /** 1 when written first, one more at each change. */
  readonly version: number
  readonly updatedAt: Date
}

/** A note without its text, as a list gives it. */
export type NoteHead = Omit<Note, 'text'> & { readonly size: number }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
/** The note is not at the version the change named: `current` is its version, `null` for none. */
export type Stale = {
  readonly _tag: 'Stale'
  readonly path: string
  readonly current: number | null
}
/** A note is already at the path a move names. */
export type PathTaken = { readonly _tag: 'PathTaken'; readonly path: string }

/** Storage of notes. On failure nothing has changed. */
/**
 * Who reads a note to change it: one version of a conversation (ADR 0058, ADR 0061). Another
 * version of it did not read what this one read.
 */
export type NoteReader = {
  /** The conversation. */
  readonly room: string
  /** The number of its version, 0 for the first. */
  readonly branch: number
}

export interface NoteStore {
  /** The note at `path`, or `null` when there is none. */
  read(root: NoteRoot, path: string): Promise<Result<Note | null, StorageUnavailable>>
  /** The notes whose path starts with `prefix`, without their text, ordered by path. */
  list(root: NoteRoot, prefix: string): Promise<Result<readonly NoteHead[], StorageUnavailable>>
  /**
   * Writes the note, which must be at version `expected`, or absent for `null`. Fails with `Stale`
   * otherwise.
   */
  write(
    note: Pick<Note, 'root' | 'path' | 'text' | 'links' | 'askedBy'>,
    expected: number | null,
    at: Date,
  ): Promise<Result<Note, StorageUnavailable | Stale>>
  /**
   * Moves the note at `from`, which must be at version `expected`, to `to`, one version later.
   * Fails with `Stale` when it is not there at that version, and with `PathTaken` when a note is
   * at `to`.
   */
  move(
    root: NoteRoot,
    from: string,
    to: string,
    expected: number,
    at: Date,
  ): Promise<Result<Note, StorageUnavailable | Stale | PathTaken>>
  /** Removes the note at `path`; `false` when there was none. */
  remove(root: NoteRoot, path: string): Promise<Result<boolean, StorageUnavailable>>
  /** Keeps that `reader` read the note at `version`. */
  markRead(
    reader: NoteReader,
    root: NoteRoot,
    path: string,
    version: number,
  ): Promise<Result<void, StorageUnavailable>>
  /** The last version of the note `reader` read or wrote, or `null` when it did neither. */
  readVersion(
    reader: NoteReader,
    root: NoteRoot,
    path: string,
  ): Promise<Result<number | null, StorageUnavailable>>
}
