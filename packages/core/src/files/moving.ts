// Changes the place of the files (ADR 0080). Each file is copied to the next place while the one in
// use keeps serving it, and each copy is written in the file's record. Once none is left, the next
// place is the one in use, and the former copies go. Whatever stops half-way leaves every file where
// its record says it is, and the same work goes on from there.

import { fail, ok, type Result } from '../result.ts'
import { type FilesSetting, type InstanceSettings, switched } from '../settings/port.ts'
import { sentence } from '../told.ts'
import { exactly } from './files.ts'
import type { FileStore, Places, StorageUnavailable, StoredFile } from './port.ts'

/**
 * How long another process may still use the settings it read, or bytes it just began to read: a
 * place is neither read from nor emptied before.
 */
export const PLACE_GRACE_MS = 60_000
const PAGE = 100

export type FileMoves = {
  /**
   * Does what is left of a change of place, at most `atOnce` files of it. Two processes that do it
   * at once do no harm. Returns whether something is left to do later.
   */
  step(): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Forgets the places left that no file is read from, with the copies they still hold, which stay
   * there: for a service that no longer answers.
   */
  leave(): Promise<Result<void, StorageUnavailable>>
}

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable', cause } as const)

export function createFileMoves(deps: {
  readonly records: FileStore
  readonly places: Places
  readonly settings: Pick<InstanceSettings, 'current' | 'refresh' | 'change'>
  readonly now: () => Date
  readonly graceMs?: number
  /** How many files one step handles, where a platform counts what one run reaches; all if absent. */
  readonly atOnce?: number
}): FileMoves {
  const { records, places, settings, now } = deps
  const graceMs = deps.graceMs ?? PLACE_GRACE_MS
  let running: Promise<Result<boolean, StorageUnavailable>> | null = null

  const settled = (setting: FilesSetting) =>
    now().getTime() - new Date(setting.since).getTime() >= graceMs

  /** Whether files still go to `place`: an administrator may give a change up. */
  const wanted = (place: string) => {
    const { use, next } = settings.current().files
    return place === next || place === use
  }

  async function copy(file: StoredFile, to: string): Promise<Result<void, StorageUnavailable>> {
    const source = places.at(file.place)
    const target = places.at(to)
    if (!source || !target) return unavailable('Wica does not know this place for files')
    const bytes = await source.get(file.id)
    if (!bytes.ok) return bytes
    // A file already lost where it was is lost where it goes: it must not hold back the others.
    if (bytes.value === null) console.error(`the bytes of the file ${file.id} are gone`)
    else {
      const body = bytes.value.pipeThrough(exactly(file.size, () => undefined))
      const put = await target.put(file.id, body, file.size)
      if (!put.ok) return put
    }
    // A large file takes a while: the change may have been given up meanwhile.
    await settings.refresh()
    if (!wanted(to)) return target.remove(file.id)
    const added = await records.addCopy(file.id, to)
    if (!added.ok) return added
    if (added.value) return ok(undefined)
    // It was removed meanwhile, or another process copied it: only a copy no record names goes.
    const found = await records.get(file.id)
    if (!found.ok) return found
    const named = found.value?.place === to || found.value?.copy === to
    return named ? ok(undefined) : target.remove(file.id)
  }

  /** Copies what `to` misses. Returns how many more files may be handled. */
  async function fill(to: string, limit: number): Promise<Result<number, StorageUnavailable>> {
    let left = limit
    for (let after = ''; left > 0;) {
      const page = await records.missing(to, after, Math.min(PAGE, left))
      if (!page.ok) return page
      for (const file of page.value) {
        if (!wanted(to)) return ok(left)
        const copied = await copy(file, to)
        if (!copied.ok) return copied
        left -= 1
      }
      const last = page.value.at(-1)
      if (last === undefined) return ok(left)
      after = last.id
    }
    return ok(left)
  }

  /**
   * Forgets the copies `place` holds, removing each with `remove`, then the place once no record
   * names it.
   */
  async function empty(
    place: string,
    limit: number,
    remove: (id: string) => Promise<Result<void, StorageUnavailable>>,
  ): Promise<Result<number, StorageUnavailable>> {
    let left = limit
    while (left > 0) {
      const page = await records.copiesIn(place, Math.min(PAGE, left))
      if (!page.ok) return page
      if (page.value.length === 0) break
      for (const file of page.value) {
        // Another process may have chosen this place again: its copies are then to stay.
        await settings.refresh()
        if (!settings.current().files.former.includes(place)) return ok(left)
        const removed = await remove(file.id)
        if (!removed.ok) return removed
        const dropped = await records.dropCopy(file.id, place)
        if (!dropped.ok) return dropped
        left -= 1
      }
    }
    if (left === 0) return ok(left)
    const held = await records.held(place)
    if (!held.ok) return held
    if (held.value.named > 0) return ok(left)
    const forgotten = await settings.change('files', (setting) => {
      if (!setting.former.includes(place)) return undefined
      const { [place]: _gone, ...services } = setting.services
      return { ...setting, services, former: setting.former.filter((it) => it !== place) }
    })
    return forgotten.ok ? ok(left) : unavailable(forgotten.failure)
  }

  async function run(limit: number): Promise<Result<boolean, StorageUnavailable>> {
    let left = limit
    const { next } = settings.current().files
    if (next !== null) {
      const filled = await fill(next, left)
      if (!filled.ok) return filled
      left = filled.value
      if (left === 0 || !settled(settings.current().files)) return ok(true)
      const missing = await records.missing(next, '', 1)
      if (!missing.ok) return missing
      if (missing.value.length > 0) return ok(true)
      // New files go there from now on; those that were copied are read from there next.
      const used = await settings.change('files', (setting) =>
        setting.next === next ? switched(setting, next, now()) : undefined,
      )
      if (!used.ok) return unavailable(used.failure)
    }
    const setting = settings.current().files
    if (setting.next !== null) return ok(true)
    if (setting.former.length === 0) return ok(false)
    // What a process put in the former place just before it knew, and what was copied.
    const filled = await fill(setting.use, left)
    if (!filled.ok) return filled
    const read = await records.readFrom(setting.use)
    if (!read.ok) return read
    left = filled.value
    if (!settled(setting)) return ok(true)
    for (const place of setting.former) {
      const store = places.at(place)
      if (store === null) return unavailable('Wica does not know this place for files')
      const emptied = await empty(place, left, (id) => store.remove(id))
      if (!emptied.ok) return emptied
      left = emptied.value
    }
    return ok(settings.current().files.former.length > 0)
  }

  return {
    async step() {
      running ??= run(deps.atOnce ?? Number.POSITIVE_INFINITY).finally(() => (running = null))
      const done = await running
      // Kept for the administrators, who may be looking from another process.
      const problem = done.ok ? null : sentence('The place for the files', done.failure.cause)
      const { files } = settings.current()
      if (files.problem !== problem && (files.next !== null || files.former.length > 0))
        await settings.change('files', (setting) => ({ ...setting, problem }))
      return done
    },
    async leave() {
      for (const place of settings.current().files.former) {
        const left = await empty(place, Number.POSITIVE_INFINITY, async () => ok(undefined))
        if (!left.ok) return left
      }
      return ok(undefined)
    },
  }
}
