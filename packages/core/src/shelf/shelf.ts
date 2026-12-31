// What happens on the shelf of a room (ADR 0073), over its storage and the store of files: every way
// in merges what it writes with what the others wrote meanwhile, and every way out takes the files.

import { mergeTexts } from '@workers-intelligence-commons/wica-client/merge'
import {
  passageNow,
  type Place,
  placesOfWords,
  versionsSince,
} from '@workers-intelligence-commons/wica-client/passage'
import type { Files, StoredFile } from '../files/port.ts'
import { union } from '../authz/port.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  byRoom,
  type Saved,
  type Shelf,
  type ShelfFailure,
  type ShelfStore,
  type StorageUnavailable,
  type TextVersion,
  type Thing,
  type VersionHead,
  TEXT_MAX,
  THINGS_MAX,
  type WholeThing,
  type Writer,
  type WrittenFrom,
} from './port.ts'

/** Characters of a name. */
export const NAME_MAX = 120
/** Characters of a text its thing shows without being opened. */
const EXCERPT = 160
/** How long what was taken off can be put back. */
export const OFF_MS = 30 * 86_400_000
/** Saves of one writer closer than this are one moment of the history. */
const MOMENT_MS = 5 * 60_000
/** How many times a change is tried again on what others wrote meanwhile. */
const TRIES = 20
/** Things one round of the sweep erases. */
const SWEPT = 50

type Outcome<A> = Promise<Result<A, ShelfFailure>>

const unknown = () => fail({ _tag: 'UnknownThing' as const })

const excerptOf = (text: string) =>
  text
    .slice(0, EXCERPT * 4)
    .replaceAll(/[#*_`>|~]+|\[|\]\([^)]*\)/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, EXCERPT)

const lineOf = (name: string) =>
  name
    .replaceAll(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, NAME_MAX)

/** Whether `after` still holds all of `before` in one or two runs, as when someone writes on. */
function holdsAllOf(before: string, after: string): boolean {
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let end = 0
  while (
    end < before.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++
  return start + end >= before.length
}

async function idFrom(...parts: readonly string[]): Promise<string> {
  const text = new TextEncoder().encode(parts.join('\n'))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', text))
  return [...digest.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Whose words the thing holds once `askedBy` changed a part of it; unknown stays unknown. */
const withWords = ({ askedBy: before }: Thing, askedBy: readonly string[]) =>
  before === null ? null : union(before, askedBy)

export function createShelf(deps: {
  /** Forgets who the erased folders were shared with; nothing to forget when absent. */
  readonly forgetFolders?: (ids: readonly string[]) => Promise<unknown>
  readonly store: ShelfStore
  readonly files: Pick<Files, 'find' | 'copy' | 'remove'>
  readonly now: () => Date
  readonly newId: () => string
}): Shelf {
  const { store, files, now } = deps

  const thingOf = async (id: string): Outcome<WholeThing> => {
    const found = await store.get(id)
    if (!found.ok) return found
    return found.value === null ? unknown() : ok(found.value)
  }

  /** The folder `id` of the room when it can take things in. */
  async function folderIn(room: string, id: string | null): Outcome<string | null> {
    if (id === null) return ok(null)
    const found = await thingOf(id)
    if (!found.ok) return found
    if (found.value.room !== room || found.value.takenAt !== null) return unknown()
    return found.value.kind === 'folder' ? ok(id) : fail({ _tag: 'NotA', kind: 'folder' })
  }

  /** What goes with a thing: what a folder holds, and what it was taken off with. */
  async function withInside(thing: Thing): Outcome<Thing[]> {
    if (thing.kind !== 'folder') return ok([thing])
    const all = await store.of([thing.room])
    if (!all.ok) return all
    const taken = thing.takenAt?.getTime() ?? null
    return ok([
      thing,
      ...all.value.filter(
        (it) =>
          it.folder === thing.id &&
          (taken === null ? it.takenAt === null : it.takenAt?.getTime() === taken),
      ),
    ])
  }

  type New = Pick<WholeThing, 'room' | 'kind' | 'name' | 'by'> &
    Partial<
      Pick<
        WholeThing,
        'id' | 'folder' | 'source' | 'fileId' | 'mediaType' | 'size' | 'body' | 'data' | 'askedBy'
      >
    >

  const made = (thing: New): WholeThing => {
    const at = now()
    return {
      id: deps.newId(),
      folder: null,
      source: null,
      fileId: null,
      mediaType: null,
      size: null,
      body: null,
      data: null,
      askedBy: null,
      ...thing,
      name: lineOf(thing.name) || 'Untitled',
      revision: 1,
      version: thing.kind === 'text' ? 1 : 0,
      excerpt: thing.kind === 'text' ? excerptOf(thing.body ?? '') : '',
      createdAt: at,
      updatedAt: at,
      takenAt: null,
      openedAt: null,
    }
  }

  async function add(thing: New, action: string | null = null): Outcome<WholeThing> {
    if ((thing.body?.length ?? 0) > TEXT_MAX) return fail({ _tag: 'TooLong' })
    const folder = await folderIn(thing.room, thing.folder ?? null)
    if (!folder.ok) return folder
    const all = await store.of([thing.room])
    if (!all.ok) return all
    if (all.value.length >= THINGS_MAX) return fail({ _tag: 'Full' })
    const whole = made(thing)
    const added = await store.add(whole, action)
    if (!added.ok) return added
    if (added.value) return ok(whole)
    // The same page or the same file was kept meanwhile, or the same request came twice.
    const there =
      whole.source === null ? await store.get(whole.id) : await store.from(whole.room, whole.source)
    if (!there.ok) return there
    return there.value === null ? unknown() : ok(there.value)
  }

  /** Puts back what goes with a thing that was taken off. */
  async function putBack(thing: Thing): Outcome<void> {
    if (thing.takenAt === null) return ok(undefined)
    const inside = await withInside(thing)
    if (!inside.ok) return inside
    return store.arrange(
      inside.value.map(({ id }) => id),
      { takenAt: null },
    )
  }

  /** What was already kept from `source`, back on the shelf when it was taken off. */
  async function already(room: string, source: string): Outcome<WholeThing | null> {
    const found = await store.from(room, source)
    if (!found.ok || found.value === null) return found
    const back = await putBack(found.value)
    return back.ok ? thingOf(found.value.id) : back
  }

  /**
   * Writes a text as `next` makes it from the text as it is now, again on what others wrote
   * meanwhile. A save named `action` that was already made changes nothing.
   */
  async function write(
    id: string,
    { by, askedBy }: { readonly by: Writer; readonly askedBy: readonly string[] },
    action: string | null,
    next: (current: WholeThing) => Outcome<{ readonly text: string; readonly twice?: boolean }>,
  ): Outcome<Saved> {
    for (let tries = 0; tries < TRIES; tries++) {
      const found = await thingOf(id)
      if (!found.ok) return found
      const current = found.value
      if (current.kind !== 'text') return fail({ _tag: 'NotA', kind: 'text' })
      if (action !== null) {
        const acted = await store.acted(id, action)
        if (!acted.ok) return acted
        if (acted.value) return ok({ thing: current, twice: false })
      }
      const written = await next(current)
      if (!written.ok) return written
      const { text, twice = false } = written.value
      if (text.length > TEXT_MAX) return fail({ _tag: 'TooLong' })
      if (text === current.body) {
        if (action === null) return ok({ thing: current, twice })
        // The save is named all the same: sent again after others wrote, it would add their words twice.
        const named = await store.change(id, current.revision, {}, { action })
        if (named.ok) return ok({ thing: named.value, twice })
        if (named.failure._tag !== 'Stale') return named as Result<never, StorageUnavailable>
        continue
      }
      const at = now()
      const version: TextVersion = { version: current.version + 1, text, by, at }
      const without = await passedOver(current, version)
      if (!without.ok) return without
      const changed = await store.change(
        id,
        current.revision,
        {
          body: text,
          excerpt: excerptOf(text),
          version: version.version,
          by,
          // What was there may still be in it, and an earlier version may come back.
          askedBy: withWords(current, askedBy),
          updatedAt: at,
        },
        { version, without: without.value, action },
      )
      if (changed.ok) return ok({ thing: changed.value, twice })
      if (changed.failure._tag !== 'Stale') return changed as Result<never, StorageUnavailable>
    }
    return fail({ _tag: 'StorageUnavailable', cause: 'the text changes too often' })
  }

  /**
   * The version `next` makes needless: the one before it, when the same person or Wicamarade wrote
   * on from it within a few minutes and kept every letter of it. So what someone types leaves a few
   * versions, and nothing that was ever removed is missing from them.
   */
  async function passedOver(
    current: WholeThing,
    next: TextVersion,
  ): Promise<Result<readonly number[], StorageUnavailable>> {
    if (current.by !== next.by || !holdsAllOf(current.body ?? '', next.text)) return ok([])
    const versions = await store.versions(current.id)
    if (!versions.ok) return versions
    const [last, before] = versions.value
    const oneMoment =
      last !== undefined &&
      before !== undefined &&
      last.version === current.version &&
      before.by === last.by &&
      next.at.getTime() - before.at.getTime() < MOMENT_MS
    return ok(oneMoment ? [last.version] : [])
  }

  /**
   * Which of the places of `body` that say `old` is where a comment was made; `null` when none is
   * sure to be.
   */
  async function standing(
    id: string,
    old: string,
    body: string,
    place: Place,
  ): Outcome<number | null> {
    const versions = await store.versions(id)
    if (!versions.ok) return versions
    const since: string[] = []
    for (const version of versionsSince(
      versions.value.map((it) => it.version),
      place.version,
    )) {
      const read = await store.version(id, version)
      if (!read.ok) return read
      if (read.value !== null) since.push(read.value.text)
    }
    // The passage may be longer than what is replaced in it: where it stands says which one it is.
    const words = since[0]?.slice(place.start, place.end) ?? old
    const found = passageNow(since, body, place, words.includes(old) ? words : old)
    if (found === null) return ok(null)
    const there = placesOfWords(body, old).filter(
      (at) => at < found.end && at + old.length > found.start,
    )
    return ok(there.length === 1 ? there[0]! : null)
  }

  /** Gives a kept page other data, or another page in its place. */
  async function changePage(
    id: string,
    by: Writer,
    to: { readonly html?: string; readonly data?: unknown; readonly askedBy: readonly string[] },
  ): Outcome<WholeThing> {
    for (let tries = 0; tries < TRIES; tries++) {
      const found = await thingOf(id)
      if (!found.ok) return found
      if (found.value.kind !== 'page') return fail({ _tag: 'NotA', kind: 'page' })
      // Nothing of what was there stays once the page and its data are both replaced.
      const whole = to.html !== undefined && (to.data !== undefined || found.value.data === null)
      const changed = await store.change(id, found.value.revision, {
        askedBy: whole ? to.askedBy : withWords(found.value, to.askedBy),
        ...(to.html === undefined ? {} : { body: to.html }),
        ...(to.data === undefined ? {} : { data: JSON.stringify(to.data) }),
        by,
        updatedAt: now(),
      })
      if (changed.ok) return changed
      if (changed.failure._tag !== 'Stale') return changed as Result<never, StorageUnavailable>
    }
    return fail({ _tag: 'StorageUnavailable', cause: 'the page changes too often' })
  }

  /** Erases the things with their files: the files first, so that a failure leaves them named. */
  async function erase(things: readonly Thing[]): Promise<Result<void, StorageUnavailable>> {
    for (const { fileId } of things) {
      if (fileId === null) continue
      const file = await files.find(fileId)
      if (!file.ok) return file
      const removed = file.value === null ? ok(undefined) : await files.remove(file.value)
      if (!removed.ok) return removed
    }
    for (const [room, some] of byRoom(things)) {
      const erased = await store.erase(
        room,
        some.map(({ id }) => id),
      )
      if (!erased.ok) return erased
    }
    // A folder that is gone is shared with no one. Kept a while by a failure, it opens nothing.
    const folders = things.filter(({ kind }) => kind === 'folder').map(({ id }) => id)
    if (folders.length > 0) await deps.forgetFolders?.(folders)
    return ok(undefined)
  }

  return {
    of: (rooms: readonly string[]) => store.of(rooms),
    thing: thingOf,
    versions: (id: string): Promise<Result<VersionHead[], StorageUnavailable>> =>
      store.versions(id),
    async version(id: string, version: number): Outcome<TextVersion> {
      const found = await store.version(id, version)
      if (!found.ok) return found
      return found.value === null ? fail({ _tag: 'UnknownVersion' }) : ok(found.value)
    },
    open: (room: string, id: string | null) => store.open(room, id, now()),

    async newText(
      text: Pick<WholeThing, 'room' | 'name' | 'by'> & {
        readonly folder?: string | null
        readonly text: string
        readonly askedBy: readonly string[]
        readonly action?: string
      },
    ): Outcome<WholeThing> {
      const { text: body, action, ...rest } = text
      const id = action === undefined ? {} : { id: await idFrom(text.room, action) }
      return add({ ...rest, ...id, kind: 'text', body }, action ?? null)
    },
    newFolder: (folder: Pick<WholeThing, 'room' | 'name' | 'by'>) =>
      add({ ...folder, kind: 'folder' }),

    save: (
      id: string,
      save: {
        readonly by: Writer
        readonly askedBy: readonly string[]
        readonly text: string
        readonly from: WrittenFrom
        readonly action?: string
      },
    ) =>
      write(id, save, save.action ?? null, async (current) => {
        let was: string
        if ('was' in save.from) was = save.from.was
        else {
          const read = await store.version(id, save.from.version)
          if (!read.ok) return read
          if (read.value === null) return fail({ _tag: 'UnknownVersion' })
          was = read.value.text
        }
        return ok(mergeTexts(was, save.text, current.body ?? ''))
      }),
    edit: (
      id: string,
      edit: {
        readonly by: Writer
        readonly askedBy: readonly string[]
        readonly old: string
        readonly new: string
        readonly every: boolean
        readonly place?: Place
      },
    ) =>
      write(id, edit, null, async (current) => {
        const parts = (current.body ?? '').split(edit.old)
        const times = edit.old === '' ? 0 : parts.length - 1
        if (times > 1 && !edit.every && edit.place !== undefined) {
          const at = await standing(id, edit.old, current.body ?? '', edit.place)
          if (!at.ok) return at
          if (at.value !== null) {
            const [before, after] = [at.value, at.value + edit.old.length]
            const body = current.body ?? ''
            return ok({ text: body.slice(0, before) + edit.new + body.slice(after) })
          }
        }
        if (times === 0 || (times > 1 && !edit.every)) return fail({ _tag: 'Passage', times })
        return ok({ text: parts.join(edit.new) })
      }),
    bringBack: (id: string, version: number, by: Writer, askedBy: readonly string[]) =>
      write(id, { by, askedBy }, null, async () => {
        const found = await store.version(id, version)
        if (!found.ok) return found
        return found.value === null
          ? fail({ _tag: 'UnknownVersion' })
          : ok({ text: found.value.text })
      }),

    async keepPage(
      page: Pick<WholeThing, 'room' | 'name' | 'by'> & {
        readonly call: string
        readonly html: string
        readonly data?: unknown
        readonly askedBy: readonly string[]
      },
    ): Outcome<WholeThing> {
      const { call, html, data, ...rest } = page
      const source = `call:${call}`
      const there = await already(page.room, source)
      if (!there.ok) return there
      if (there.value !== null) return ok(there.value)
      return add({
        ...rest,
        kind: 'page',
        source,
        body: html,
        data: data === undefined ? null : JSON.stringify(data),
      })
    },
    changePage,
    async pageData(
      room: string,
      call: string,
      by: Writer,
      data: unknown,
      askedBy: readonly string[],
    ): Promise<Result<boolean, ShelfFailure>> {
      const found = await store.from(room, `call:${call}`)
      if (!found.ok) return found
      if (found.value === null) return ok(false)
      const changed = await changePage(found.value.id, by, { data, askedBy })
      return changed.ok ? ok(true) : changed
    },

    async keepFile(
      room: string,
      file: StoredFile,
      by: Writer,
      person: string,
      name?: string,
      shared = false,
      askedBy: readonly string[] | null = null,
    ): Outcome<WholeThing> {
      const source = `file:${file.id}`
      const there = await already(room, source)
      if (!there.ok) return there
      if (there.value !== null) return ok(there.value)
      const own =
        file.origin === 'person' && file.conversationId === room && !shared
          ? ok(file)
          : await files.copy(file, { conversationId: room, person })
      if (!own.ok) return own
      return add({
        room,
        kind: 'file',
        name: name ?? file.name,
        by,
        source,
        fileId: own.value.id,
        mediaType: own.value.mediaType,
        size: own.value.size,
        askedBy,
      })
    },

    async rename(id: string, name: string, askedBy: readonly string[]): Outcome<void> {
      const line = lineOf(name)
      for (let tries = 0; tries < TRIES; tries++) {
        const found = await thingOf(id)
        if (!found.ok) return found
        if (line === '' || line === found.value.name) return ok(undefined)
        const changed = await store.change(id, found.value.revision, {
          name: line,
          askedBy: withWords(found.value, askedBy),
        })
        if (changed.ok) return ok(undefined)
        if (changed.failure._tag !== 'Stale') return changed as Result<never, StorageUnavailable>
      }
      return fail({ _tag: 'StorageUnavailable', cause: 'the thing changes too often' })
    },
    async move(room: string, ids: readonly string[], folder: string | null): Outcome<void> {
      const into = await folderIn(room, folder)
      if (!into.ok) return into
      for (const id of ids) {
        const found = await thingOf(id)
        if (!found.ok) return found
        if (found.value.room !== room) return unknown()
        if (found.value.kind === 'folder') return fail({ _tag: 'NotA', kind: 'text' })
      }
      return store.arrange(ids, { folder })
    },
    async takeOff(id: string): Outcome<void> {
      const found = await thingOf(id)
      if (!found.ok) return found
      if (found.value.takenAt !== null) return ok(undefined)
      const inside = await withInside(found.value)
      if (!inside.ok) return inside
      return store.arrange(
        inside.value.map((it) => it.id),
        { takenAt: now() },
      )
    },
    async putBack(id: string): Outcome<void> {
      const found = await thingOf(id)
      return found.ok ? putBack(found.value) : found
    },
    async erase(id: string): Outcome<void> {
      const found = await thingOf(id)
      if (!found.ok) return found
      const inside = await withInside(found.value)
      return inside.ok ? erase(inside.value) : inside
    },

    async filesOf(room: string): Promise<Result<ReadonlySet<string>, StorageUnavailable>> {
      const found = await store.of([room])
      if (!found.ok) return found
      return ok(new Set(found.value.flatMap(({ fileId }) => (fileId === null ? [] : [fileId]))))
    },
    async copy(from: string, to: string, person: string): Promise<Result<void, ShelfFailure>> {
      const all = await store.of([from])
      if (!all.ok) return all
      const things = all.value.filter(({ takenAt }) => takenAt === null)
      // The folders come first, since what they hold names them.
      for (const head of things.toSorted((a, b) => rank(a) - rank(b))) {
        const found = await thingOf(head.id)
        if (!found.ok) return found
        const thing = found.value
        let own: Pick<WholeThing, 'fileId'> = { fileId: null }
        if (thing.fileId !== null) {
          const file = await files.find(thing.fileId)
          if (!file.ok) return file
          if (file.value === null) continue
          const copied = await files.copy(file.value, { conversationId: to, person })
          if (!copied.ok) return copied
          own = { fileId: copied.value.id }
        }
        const added = await store.add(
          {
            ...thing,
            ...own,
            id: await idFrom(thing.id, to),
            room: to,
            folder: thing.folder === null ? null : await idFrom(thing.folder, to),
            revision: 1,
            version: thing.kind === 'text' ? 1 : 0,
            openedAt: null,
          },
          null,
        )
        if (!added.ok) return added
      }
      return ok(undefined)
    },
    forget: (rooms: readonly string[]) => store.eraseRooms(rooms),
    async sweep(): Promise<Result<Date | null, StorageUnavailable>> {
      const due = await store.takenBefore(new Date(now().getTime() - OFF_MS), SWEPT)
      if (!due.ok) return due
      const erased = await erase(due.value)
      if (!erased.ok) return erased
      const first = await store.firstTakenAt()
      if (!first.ok) return first
      return ok(first.value === null ? null : new Date(first.value.getTime() + OFF_MS))
    },
  }
}

const rank = (thing: Thing) => (thing.kind === 'folder' ? 0 : 1)
