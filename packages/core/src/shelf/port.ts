// The contract of the shelf's storage (ADR 0073): what is kept in each room, the versions of its
// texts, and what the person has open; and of the shelf over it, which the rest of Wica uses. A change and its entry in the shelf's stream commit together.

import { placed } from '../authz/port.ts'
import type { ThingKind } from '@workers-intelligence-commons/wica-client/api'
import type { Place } from '@workers-intelligence-commons/wica-client/passage'
import type { FilesFull, StoredFile } from '../files/port.ts'
import type { Result } from '../result.ts'

export type { ThingKind }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** The thing changed since it was read, or is gone: `revision` is not its revision any more. */
export type Stale = { readonly _tag: 'Stale' }

/** Who writes: `person:<id>` or `agent:<id>`. */
export type Writer = `person:${string}` | `agent:${string}`

export type Thing = {
  readonly id: string
  /** The conversation whose shelf holds it; the channel's for its seats. */
  readonly room: string
  readonly kind: ThingKind
  readonly name: string
  /** The folder it is in. A folder is in none. */
  readonly folder: string | null
  /** What it was kept from, once per room: `call:<id>` for a page, `file:<id>` for a file. */
  readonly source: string | null
  readonly fileId: string | null
  readonly mediaType: string | null
  /** The bytes of a file. */
  readonly size: number | null
  /** One more at each change of any kind, which a change names. */
  readonly revision: number
  /** The version of a text; 0 for anything else. */
  readonly version: number
  readonly by: Writer
  /**
   * Whose words a text or a page holds: those of whoever had it made or changed it since, whoever
   * keeps it. What an agent does once it read them stays within what they may reach, and what a page
   * sends is asked by them too (ADR 0082). `null` when nothing says it, as for what is neither.
   */
  readonly askedBy: readonly string[] | null
  readonly excerpt: string
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly takenAt: Date | null
  /** When the person opened it, while it is what they have open. */
  readonly openedAt: Date | null
}

/** The things of each room among `things`. */
export function byRoom(things: readonly Thing[]): ReadonlyMap<string, readonly Thing[]> {
  const rooms = new Map<string, Thing[]>()
  for (const thing of things) {
    const some = rooms.get(thing.room)
    if (some) some.push(thing)
    else rooms.set(thing.room, [thing])
  }
  return rooms
}

/** A thing with what it holds: the Markdown of a text, or the HTML of a page and its data as JSON. */
export type WholeThing = Thing & { readonly body: string | null; readonly data: string | null }

export type TextVersion = {
  readonly version: number
  readonly text: string
  readonly by: Writer
  readonly at: Date
}

export type VersionHead = Omit<TextVersion, 'text'>

export type ThingPatch = Partial<
  Pick<
    WholeThing,
    'name' | 'body' | 'data' | 'excerpt' | 'version' | 'by' | 'askedBy' | 'updatedAt'
  >
>

export interface ShelfStore {
  /** The things of the rooms, those taken off included, the oldest first. */
  of(rooms: readonly string[]): Promise<Result<Thing[], StorageUnavailable>>
  get(id: string): Promise<Result<WholeThing | null, StorageUnavailable>>
  /** The thing kept from `source` in the room. */
  from(room: string, source: string): Promise<Result<WholeThing | null, StorageUnavailable>>
  /**
   * Adds a thing, a text with its first version. When one of its identifier or of its source is
   * already in the room, nothing changes. Returns whether it was added.
   */
  add(thing: WholeThing, action: string | null): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Changes the thing, which must be at `revision`. `version` joins its versions, those of
   * `without` leave them, and `action` names the save, once for each text.
   */
  change(
    id: string,
    revision: number,
    patch: ThingPatch,
    save?: {
      readonly version?: TextVersion
      readonly without?: readonly number[]
      readonly action?: string | null
    },
  ): Promise<Result<WholeThing, StorageUnavailable | Stale>>
  /** Moves the things into a folder, or takes them off, or puts them back, all of them or none. */
  arrange(
    ids: readonly string[],
    to: { readonly folder: string | null } | { readonly takenAt: Date | null },
  ): Promise<Result<void, StorageUnavailable>>
  /** The versions of a text, the latest first. */
  versions(id: string): Promise<Result<VersionHead[], StorageUnavailable>>
  version(id: string, version: number): Promise<Result<TextVersion | null, StorageUnavailable>>
  /** Whether a save named `action` was already made on the text. */
  acted(id: string, action: string): Promise<Result<boolean, StorageUnavailable>>
  /** Says what the person has open in the room: one thing, or none. */
  open(room: string, id: string | null, at: Date): Promise<Result<void, StorageUnavailable>>
  /** At most `limit` things taken off before `before`, the first ones first. */
  takenBefore(before: Date, limit: number): Promise<Result<Thing[], StorageUnavailable>>
  firstTakenAt(): Promise<Result<Date | null, StorageUnavailable>>
  /** Erases the things with their versions, and what the stream's history still said of them. */
  erase(room: string, ids: readonly string[]): Promise<Result<void, StorageUnavailable>>
  /** Erases the whole shelves of the rooms with their streams. */
  eraseRooms(rooms: readonly string[]): Promise<Result<void, StorageUnavailable>>
}

/** A folder as the authorization sees it: its owner's, and shared by itself (ADR 0082). */
export const folderResource = (id: string, owner: string): ReturnType<typeof placed> =>
  placed('folder', id, {
    owner: { kind: 'person', personId: owner },
    visibility: { level: 'private' },
  })

/** Characters a text holds at most. */
export const TEXT_MAX = 200_000
/** Things one shelf holds at most, those taken off included. */
export const THINGS_MAX = 1000

export type ShelfFailure =
  | StorageUnavailable
  | { readonly _tag: 'UnknownThing' }
  | { readonly _tag: 'NotA'; readonly kind: ThingKind }
  | { readonly _tag: 'TooLong' }
  | { readonly _tag: 'Full' }
  /** The person has no room left for a file (ADR 0110). */
  | FilesFull
  /** The version a whole text was written from is no longer kept. */
  | { readonly _tag: 'UnknownVersion' }
  /** The passage is there `times` times, where a change needs exactly one. */
  | { readonly _tag: 'Passage'; readonly times: number }

type Outcome<A> = Promise<Result<A, ShelfFailure>>

export type Saved = { readonly thing: WholeThing; readonly twice: boolean }

/** Where a whole text comes from: the text it was written from, or the version its writer read. */
export type WrittenFrom = { readonly was: string } | { readonly version: number }

/** The shelves of the rooms: what the services, the conversations and the erasures ask of them. */
export interface Shelf {
  of(rooms: readonly string[]): Promise<Result<Thing[], StorageUnavailable>>
  thing(id: string): Outcome<WholeThing>
  versions(id: string): Promise<Result<VersionHead[], StorageUnavailable>>
  version(id: string, version: number): Outcome<TextVersion>
  open(room: string, id: string | null): Promise<Result<void, StorageUnavailable>>
  /** Puts a new text on the shelf. The same `action` again gives the text it made. */
  newText(
    text: Pick<WholeThing, 'room' | 'name' | 'by'> & {
      readonly folder?: string | null
      readonly text: string
      /** Whose words it holds. */
      readonly askedBy: readonly string[]
      readonly action?: string
    },
  ): Outcome<WholeThing>
  newFolder(folder: Pick<WholeThing, 'room' | 'name' | 'by'>): Outcome<WholeThing>
  /** Writes a whole text, with what others wrote since the text it comes from. */
  save(
    id: string,
    save: {
      readonly by: Writer
      /** Whose words it adds. */
      readonly askedBy: readonly string[]
      readonly text: string
      readonly from: WrittenFrom
      readonly action?: string
    },
  ): Outcome<Saved>
  /**
   * Replaces one exact passage of the text as it is now. When `old` is there several times, `place`,
   * where a person commented on it, says which one: the one that stands there now, or none.
   */
  edit(
    id: string,
    edit: {
      readonly by: Writer
      /** Whose words it adds. */
      readonly askedBy: readonly string[]
      readonly old: string
      readonly new: string
      readonly every: boolean
      readonly place?: Place
    },
  ): Outcome<Saved>
  /** Makes an earlier version the text again, as one more change that can be undone too. */
  bringBack(id: string, version: number, by: Writer, askedBy: readonly string[]): Outcome<Saved>
  /** Keeps a page; one kept from the same call is the one already there. */
  keepPage(
    page: Pick<WholeThing, 'room' | 'name' | 'by'> & {
      readonly call: string
      readonly html: string
      readonly data?: unknown
      readonly askedBy: readonly string[]
    },
  ): Outcome<WholeThing>
  changePage(
    id: string,
    by: Writer,
    to: {
      readonly html?: string
      readonly data?: unknown
      /** Who gives it. */
      readonly askedBy: readonly string[]
    },
  ): Outcome<WholeThing>
  /** Gives new data to the page kept from the call, if one was; whether one was. */
  pageData(
    room: string,
    call: string,
    by: Writer,
    data: unknown,
    askedBy: readonly string[],
  ): Promise<Result<boolean, ShelfFailure>>
  /**
   * Keeps a file. One the person brought becomes the shelf's; one a call returned stays with the
   * conversation that names it, and the shelf has a copy of its own, as it does of one that something
   * else keeps (`shared`), such as the wall of the room.
   */
  keepFile(
    room: string,
    file: StoredFile,
    by: Writer,
    person: string,
    name?: string,
    shared?: boolean,
    /** Whose words it holds; the person who put it there alone when nothing says it. */
    askedBy?: readonly string[] | null,
  ): Outcome<WholeThing>
  /** Gives it another name, which `askedBy` ask for. */
  rename(id: string, name: string, askedBy: readonly string[]): Outcome<void>
  /** Moves the things into a folder of their shelf, or out of one with `null`. */
  move(room: string, ids: readonly string[], folder: string | null): Outcome<void>
  /** Takes a thing off the shelf, a folder with what it holds. */
  takeOff(id: string): Outcome<void>
  putBack(id: string): Outcome<void>
  /** Erases a thing for good, a folder with what goes with it. */
  erase(id: string): Outcome<void>
  /** The files the shelf of a room names. */
  filesOf(room: string): Promise<Result<ReadonlySet<string>, StorageUnavailable>>
  /** Copies what is on the shelf of `from` onto that of `to`, once however often it is asked. */
  copy(from: string, to: string, person: string): Promise<Result<void, ShelfFailure>>
  /** Erases the shelves of the rooms, whose files go with their conversations. */
  forget(rooms: readonly string[]): Promise<Result<void, StorageUnavailable>>
  /** Erases what has been off for 30 days; returns when the next one is due. */
  sweep(): Promise<Result<Date | null, StorageUnavailable>>
}
