// The files Wica keeps (ADR 0072): their bytes in a store of objects, and what Wica knows of each
// one in its database.

import { Refusal } from '../refusal.ts'
import type { Result } from '../result.ts'

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** The bytes of a file as they pass, never held whole. */
export type Bytes = ReadableStream<Uint8Array<ArrayBuffer>>

/** Where the bytes of the files are, each under a key made of letters, digits, `-` and `_`. */
export interface ObjectStore {
  /**
   * Keeps the `size` bytes of `body` under `key`, in place of what was there. The object is
   * readable only once it is whole: a `body` that fails makes this fail, and shows nothing of it.
   */
  put(key: string, body: Bytes, size: number): Promise<Result<void, StorageUnavailable>>
  /** The object under `key`, or `null` when there is none. */
  get(key: string): Promise<Result<Bytes | null, StorageUnavailable>>
  /** Removes the object, and what an interrupted `put` left of it. Nothing under `key` is no failure. */
  remove(key: string): Promise<Result<void, StorageUnavailable>>
}

/**
 * Where a file stands. Its record is written before its bytes and removed after them, so every
 * object has a record:
 * - `arriving`: its bytes are not all there yet;
 * - `waiting`: it is whole, and Wica has not checked yet that its conversation kept it;
 * - `kept`: it is whole, and goes with its conversation;
 * - `leaving`: its bytes are being removed;
 * - `lost`: it is only in a service that was left (ADR 0080), where a return to it finds it again.
 */
export type FileState = 'arriving' | 'waiting' | 'kept' | 'leaving' | 'lost'

/** What brought the file: a call of a tool that returned it, or its person. */
export type FileOrigin = 'call' | 'person'

export type StoredFile = {
  /** Names the file, and its object. */
  readonly id: string
  /** The person whose conversation it is; `null` once they are gone. */
  readonly person: string | null
  /** `null` once the conversation is gone, while the bytes still have to go. */
  readonly conversationId: string | null
  readonly origin: FileOrigin
  readonly name: string
  readonly mediaType: string
  /** In bytes. */
  readonly size: number
  readonly state: FileState
  /** When it last began to arrive. */
  readonly createdAt: Date
  /** The place its bytes are read from (ADR 0080). */
  readonly place: string
  /** Another place that holds the same bytes, while the files change place; `null` for none. */
  readonly copy: string | null
}

/**
 * What the files of a person may take together (ADR 0110). Those kept or waiting count, and those
 * whose bytes may still be arriving, since they began after `arrivingSince`.
 */
export type Allowance = {
  readonly person: string
  /** The bytes of the file that begins. */
  readonly size: number
  /** The most bytes of all the files of the person, this one included. */
  readonly most: number
  readonly arrivingSince: Date
}

/** The records of the files. */
export interface FileStore {
  /**
   * Writes a new record, only while the file fits `within` when it is given: `false`, with nothing
   * written, when it does not. Of several at once, those that would pass it together do not all fit.
   */
  insert(file: StoredFile, within?: Allowance): Promise<Result<boolean, StorageUnavailable>>
  get(id: string): Promise<Result<StoredFile | null, StorageUnavailable>>
  /** The files of the conversations, in every state, the oldest first. */
  of(conversationIds: readonly string[]): Promise<Result<StoredFile[], StorageUnavailable>>
  /**
   * Changes the record when it is in a state of `from`, older than `before` when it is given, and
   * fits `within` when it is given, as `insert` counts it, besides the other files of its person.
   * Returns whether it was: of two changes at once, one finds the other's state.
   */
  move(
    id: string,
    when: {
      readonly from: readonly FileState[]
      readonly before?: Date
      readonly within?: Allowance
    },
    to: Partial<Pick<StoredFile, 'name' | 'createdAt' | 'place' | 'copy'>> & {
      readonly state: FileState
    },
  ): Promise<Result<boolean, StorageUnavailable>>
  /** The bytes that the files of `person` take, counted as an `Allowance` counts them. */
  used(person: string, arrivingSince: Date): Promise<Result<number, StorageUnavailable>>
  /** Removes the record of a file that is `leaving`. */
  remove(id: string): Promise<Result<void, StorageUnavailable>>
  /**
   * At most `limit` files in one of `states` made before `before`, of `person` when it is given, by
   * identifier, after the identifier `after`.
   */
  due(asked: {
    readonly states: readonly FileState[]
    readonly before: Date
    readonly person?: string
    readonly after: string
    readonly limit: number
  }): Promise<Result<StoredFile[], StorageUnavailable>>
  /**
   * At most `limit` whole files of which `place` holds no bytes, by identifier, after the
   * identifier `after`.
   */
  missing(
    place: string,
    after: string,
    limit: number,
  ): Promise<Result<StoredFile[], StorageUnavailable>>
  /**
   * At most `limit` files, in any state, that have their second copy in `place`, by identifier,
   * after the identifier `after`.
   */
  copiesIn(
    place: string,
    after: string,
    limit: number,
  ): Promise<Result<StoredFile[], StorageUnavailable>>
  /** Says that `place` holds a copy of a file that is whole and has none; whether it was said. */
  addCopy(id: string, place: string): Promise<Result<boolean, StorageUnavailable>>
  /** Forgets the copy `place` held of a file. */
  dropCopy(id: string, place: string): Promise<Result<void, StorageUnavailable>>
  /** Has the whole files that `from` holds alone read from `to`, which does not have them. */
  giveUp(from: string, to: string): Promise<Result<void, StorageUnavailable>>
  /**
   * Has the records follow a service that is left: a file with a copy elsewhere is read from there,
   * a whole one without is `lost`, and one still arriving is `leaving`. Asked again, it goes on.
   */
  lose(place: string): Promise<Result<void, StorageUnavailable>>
  /** Has the files that were `lost` with `place` wait there again, as `settle` expects them. */
  regain(place: string): Promise<Result<void, StorageUnavailable>>
  /** How many whole files only `place` holds, and how many were `lost` with it. */
  counted(
    place: string,
  ): Promise<Result<{ readonly alone: number; readonly lost: number }, StorageUnavailable>>
  /** Each file with its copy in `place` is read from there, and its former place holds the copy. */
  readFrom(place: string): Promise<Result<void, StorageUnavailable>>
  /** How many files are whole, how many of them `place` holds, and how many records name `place`. */
  held(
    place: string,
  ): Promise<
    Result<
      { readonly total: number; readonly whole: number; readonly named: number },
      StorageUnavailable
    >
  >
}

/** The places the files may be in (ADR 0080), each with its store of objects. */
export interface Places {
  /** The place new files go to. */
  current(): string
  /** The store of a place, or `null` for one this Wica no longer knows, such as a service it left. */
  at(place: string): ObjectStore | null
}

export type NewFile = Pick<
  StoredFile,
  'person' | 'conversationId' | 'origin' | 'name' | 'mediaType' | 'size'
>

/** The files of the person would pass what this Wica keeps for each one (ADR 0110), in bytes. */
export type FilesFull = {
  readonly _tag: 'FilesFull'
  /** The size of the file that was refused. */
  readonly size: number
  readonly used: number
  readonly most: number
}

/** What the files of a person take, and may take, in bytes. */
export type FilesSpace = { readonly used: number; readonly most: number }

export type AddFailure =
  | StorageUnavailable
  | FilesFull
  | { readonly _tag: 'TooLarge'; readonly maxBytes: number }
  /** The bytes that came are not as many as was said. */
  | { readonly _tag: 'WrongSize' }
  /** This server reaches another place than the others: what it kept, they would not find. */
  | { readonly _tag: 'FilesApart' }

/** What a conversation names: whether it is there, and the files its journals hold. */
export type Naming = { readonly exists: boolean; readonly names: ReadonlySet<string> }

/** The files, with their bytes and their records kept together. */
export interface Files {
  /** The largest file this Wica keeps. */
  readonly maxBytes: number
  /**
   * Keeps a file. One that fails half-way is removed later by `clear`. With `upload`, the file is the
   * same one however many times that person sends it there under that name.
   */
  add(
    file: NewFile,
    body: Bytes,
    upload?: { readonly by: string; readonly id: string },
  ): Promise<Result<StoredFile, AddFailure>>
  /**
   * A whole file, or `null`. Where each person's agents live apart, one of someone else is found
   * only for `anyone`, by who then asks whether its conversation may be read.
   */
  find(id: string, whose?: 'anyone'): Promise<Result<StoredFile | null, StorageUnavailable>>
  /** The whole files of the conversations. */
  of(conversationIds: readonly string[]): Promise<Result<StoredFile[], StorageUnavailable>>
  /** The bytes of a file; `null` when they are gone. */
  open(file: StoredFile): Promise<Result<Bytes | null, StorageUnavailable>>
  /** Removes a file; one that fails half-way goes on when it is asked again, or by `clear`. */
  remove(file: StoredFile): Promise<Result<void, StorageUnavailable>>
  /** Removes every file of the conversations, up to the first failure: asked again, it goes on. */
  forget(conversationIds: readonly string[]): Promise<Result<void, StorageUnavailable>>
  /** Copies a file into another conversation, the same copy however many times it is asked. */
  copy(
    file: StoredFile,
    to: { readonly conversationId: string; readonly person: string },
  ): Promise<Result<StoredFile, StorageUnavailable | FilesFull>>
  /** What the files of a person take; `null` while this Wica sets no limit (ADR 0110). */
  space(person: string): Promise<Result<FilesSpace | null, StorageUnavailable>>
  /** Removes what uploads and removals that stopped half-way left more than a day ago. */
  clear(): Promise<Result<void, StorageUnavailable>>
  /**
   * Keeps each file that has waited for a day and that its conversation still holds, and removes
   * the others: a file a call returned is held once a journal names it, one a person brought as
   * long as the conversation is there.
   */
  settle(
    naming: (conversationId: string) => Promise<Result<Naming, StorageUnavailable>>,
  ): Promise<Result<void, StorageUnavailable>>
}

/** Tenths of a megabyte, rounded up, so that a file never looks as if it would have fitted. */
const megabytes = (bytes: number) => Math.ceil(bytes / 100_000) / 10

/**
 * The refusal of a file that did not fit (ADR 0110). What a person keeps is theirs to know, so `own` says
 * whether it is they who read it.
 */
export function filesFull({ size, used, most }: FilesFull, own: boolean): Refusal {
  return new Refusal(
    'FilesFull',
    own
      ? `This file of ${megabytes(size)} MB does not fit: your files take ${megabytes(used)} MB, and this Wica keeps ${megabytes(most)} MB for each person. Erase for good conversations or files on your shelves that you no longer need, or have an administrator raise the limit.`
      : 'This file does not fit: the person this conversation belongs to has no room left for it. They can make some, or an administrator can raise the limit.',
  )
}
