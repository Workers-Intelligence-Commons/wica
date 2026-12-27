// Changes the place of the files (ADR 0080). Each file is copied to the next place while the one in
// use keeps serving it, and each copy is written in the file's record once it was read back whole.
// Once none is left, the next place is the one in use, and the former copies go. Whatever stops
// half-way leaves every file where its record says it is, and the same work goes on from there.
//
// Several servers do this at once, and each may reach other bytes than the others under the name of
// one place, such as its own folder. So a server only says what it saw itself: a file it does not
// find is not copied, and nothing is removed before it saw the file in the other place.

import { fail, ok, type Result } from '../result.ts'
import {
  type FilesSetting,
  HERE,
  type InstanceSettings,
  type SettingFailure,
  SETTINGS_KEPT_MS,
  stopped,
  switched,
} from '../settings/port.ts'
import { sentence } from '../told.ts'
import { ARRIVAL_MS, exactly } from './files.ts'
import type { FileStore, ObjectStore, Places, StorageUnavailable, StoredFile } from './port.ts'
import { holds, onePlace, sameBytes } from './proof.ts'
import { createSight } from './sight.ts'

/**
 * How long another process may still use the settings it read, or bytes it just began to read: a
 * place is neither read from nor emptied before.
 */
export const PLACE_GRACE_MS = 60_000
/**
 * How long a server that does not find a copy in the place left leaves it to another one, which may
 * have it. After that, nobody has it.
 */
const ELSEWHERE_MS = 10 * PLACE_GRACE_MS
const PAGE = 100

export type LeaveFailure =
  | StorageUnavailable
  /** The places left hold alone another number of files than the one agreed to. */
  | { readonly _tag: 'HeldAlone'; readonly count: number }
  /** Another server may still put files there. */
  | { readonly _tag: 'TooSoon' }

export type FileMoves = {
  /**
   * Does what is left of a change of place, at most `atOnce` files of it. Two processes that do it
   * at once do no harm. Returns whether something is left to do later.
   */
  step(): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Has the records follow a service that was left with files, or one that is used again after it.
   * Each step does it too, so that a server which stopped half-way changes nothing.
   */
  follow(): Promise<Result<void, StorageUnavailable>>
  /** Looks whether this server sees the files of the place in use, and says it when it does not. */
  look(): Promise<void>
  /** Looks again, and says whether this server reaches another place than the one in use. */
  apart(): Promise<boolean>
  /** The files only `place` has, and those that are still being sent there. */
  left(
    place: string,
  ): Promise<Result<{ readonly alone: number; readonly arriving: number }, StorageUnavailable>>
  /**
   * Forgets the places left, whether they answer or not. The copies they still hold stay there. The
   * files they hold alone, `without` of them, are lost; an upload still on its way there fails.
   */
  leave(without: number): Promise<Result<void, LeaveFailure>>
}

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable', cause } as const)
/**
 * What a change of the setting that was not kept means here: when another server wrote first, there
 * is nothing to say, and the work goes on at the next step from what that server wrote.
 */
const unkept = (failure: SettingFailure): Result<void, StorageUnavailable> => {
  switch (failure._tag) {
    case 'SettingChanged':
      return ok(undefined)
    case 'NoSecrets':
      return unavailable('This Wica has no key to keep a secret with')
    default:
      return fail(failure)
  }
}
const UNKNOWN = 'Wica does not know this place for files'
const moving = ({ next, former }: FilesSetting) => next !== null || former.length > 0
const isWhole = ({ state }: StoredFile) => state === 'waiting' || state === 'kept'

export function createFileMoves(deps: {
  readonly records: FileStore
  readonly places: Places
  readonly settings: Pick<InstanceSettings, 'current' | 'refresh' | 'change'>
  readonly now: () => Date
  readonly graceMs?: number
  /** How many files one step handles, where a platform counts what one run reaches; all if absent. */
  readonly atOnce?: number
  /**
   * The name of this server, where servers may not all reach the same places; absent where the
   * platform gives every one the same.
   */
  readonly server?: string
}): FileMoves {
  const { records, places, settings, now } = deps
  const graceMs = deps.graceMs ?? PLACE_GRACE_MS
  let running: Promise<Result<boolean, StorageUnavailable>> | null = null
  /**
   * How far this server is in the files a place lacks. A file that is not found stays among them, so
   * each step goes on after the last one it looked at.
   */
  let round = { to: '', after: '', copied: 0, unfound: 0 }
  /** What the round before saw, and when it ended. */
  let last = { to: '', whole: -1, unfound: 0, at: Number.NEGATIVE_INFINITY }
  /** The place this server proved to be another one than the place in use, for one change. */
  let apart = ''
  /** The last change of place whose records this server followed. */
  let followed = ''

  const files = () => settings.current().files
  const sight =
    deps.server === undefined
      ? null
      : createSight({ records, places, settings, now, server: deps.server })
  const settled = (setting: FilesSetting) =>
    now().getTime() - new Date(setting.since).getTime() >= graceMs

  /** Whether files still go to `place`: an administrator may give a change up. */
  const wanted = (place: string) => place === files().next || place === files().use

  /** The bytes on their way to `to`, which stop soon after the change is given up. */
  const whileWanted = (to: string) =>
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      async transform(chunk, controller) {
        await settings.refresh()
        if (!wanted(to)) throw new Error('the change of place was given up')
        controller.enqueue(chunk)
      },
    })

  /**
   * Removes what a copy left in `to`, once no record names it. A place that was forgotten may be
   * in use again under another name, so nothing is removed there.
   */
  async function undone(id: string, to: string): Promise<Result<'gone', StorageUnavailable>> {
    const { use, next, former } = files()
    if (![use, next, ...former].includes(to)) return ok('gone')
    const removed = await places.at(to)?.remove(id)
    return removed === undefined || removed.ok ? ok('gone') : removed
  }

  /** Puts a file in `target` and reads it back beside the one it was copied from. */
  async function put(
    file: StoredFile,
    source: ObjectStore,
    target: ObjectStore,
    to: string,
  ): Promise<Result<'put' | 'unfound', StorageUnavailable>> {
    const bytes = await source.get(file.id)
    if (!bytes.ok) return bytes
    if (bytes.value === null) return ok('unfound')
    let damaged = false
    const kept = await target.put(
      file.id,
      bytes.value
        .pipeThrough(exactly(file.size, () => (damaged = true)))
        .pipeThrough(whileWanted(to)),
      file.size,
    )
    if (damaged) return ok('unfound')
    if (!kept.ok) return kept
    const [before, after] = [await source.get(file.id), await target.get(file.id)]
    if (!before.ok) return before
    if (!after.ok) return after
    if (before.value === null || after.value === null) {
      await (before.value ?? after.value)?.cancel().catch(() => undefined)
      return after.value === null
        ? unavailable('it did not give back a file it was given')
        : ok('unfound')
    }
    try {
      return (await sameBytes(before.value, after.value))
        ? ok('put')
        : unavailable('it gave back a file changed')
    } catch (cause) {
      return unavailable(cause)
    }
  }

  /** Copies one file, unless it is `gone`, removed or copied by someone else, or not found here. */
  async function copy(
    file: StoredFile,
    to: string,
    retry = true,
  ): Promise<Result<'copied' | 'gone' | 'unfound', StorageUnavailable>> {
    const source = places.at(file.place)
    const target = places.at(to)
    if (!source || !target) return unavailable(UNKNOWN)
    const done = await put(file, source, target, to)
    // A large file takes a while: the change may have been given up meanwhile.
    await settings.refresh()
    if (!wanted(to)) return undone(file.id, to)
    const found = await records.get(file.id)
    if (!found.ok) return found
    const record = found.value
    if (record?.place === to || record?.copy === to) return ok('copied')
    if (record === null || !isWhole(record)) return undone(file.id, to)
    // Another server changed its place meanwhile: the next look starts from there.
    if (record.place !== file.place) return ok('gone')
    if (!done.ok) {
      // Two servers that write one file at once may stop each other, which another try settles.
      return retry ? copy(file, to, false) : done
    }
    if (done.value === 'unfound') return ok('unfound')
    const added = await records.addCopy(file.id, to)
    if (!added.ok) return added
    if (added.value) return ok('copied')
    // It was removed meanwhile, or another process copied it: only a copy no record names goes.
    const again = await records.get(file.id)
    if (!again.ok) return again
    const named = again.value?.place === to || again.value?.copy === to
    return named ? ok('copied') : undone(file.id, to)
  }

  /** Says how many files are missing, for the administrators, who may ask another server. */
  async function report(missing: number): Promise<Result<void, StorageUnavailable>> {
    const { since } = files()
    if (files().missing === missing) return ok(undefined)
    const told = await settings.change('files', (setting) =>
      setting.missing === missing ||
      setting.since !== since ||
      (setting.next === null && setting.former.length === 0)
        ? undefined
        : { ...setting, missing },
    )
    return told.ok ? ok(undefined) : unkept(told.failure)
  }

  /**
   * Copies what `to` lacks, up to `budget.left` files. Returns whether this server looked at all of
   * them, and how many it finds nowhere, once no server copied any between two looks: `null` before.
   */
  async function fill(
    to: string,
    budget: { left: number },
  ): Promise<
    Result<{ readonly all: boolean; readonly unfound: number | null }, StorageUnavailable>
  > {
    if (round.to !== to) round = { to, after: '', copied: 0, unfound: 0 }
    // Files that were not found are looked for again, but not at every step.
    if (last.to === to && last.unfound > 0 && now().getTime() - last.at < graceMs / 2)
      return ok({ all: true, unfound: null })
    while (budget.left > 0) {
      const page = await records.missing(to, round.after, Math.min(PAGE, budget.left))
      if (!page.ok) return page
      for (const file of page.value) {
        if (!wanted(to)) return ok({ all: false, unfound: null })
        const copied = await copy(file, to)
        if (!copied.ok) return copied
        if (copied.value === 'copied') round.copied += 1
        if (copied.value === 'unfound') round.unfound += 1
        round.after = file.id
        budget.left -= 1
      }
      if (page.value.length > 0) continue
      const held = await records.held(to)
      if (!held.ok) return held
      const { whole } = held.value
      const { copied, unfound } = round
      const still = copied === 0 && last.to === to && last.whole === whole
      last = { to, whole, unfound: copied === 0 ? unfound : 0, at: now().getTime() }
      round = { to, after: '', copied: 0, unfound: 0 }
      return ok({ all: true, unfound: unfound > 0 && !still ? null : unfound })
    }
    return ok({ all: false, unfound: null })
  }

  /**
   * Removes the copies `place` holds, each once its file was seen in the place it is read from. When
   * both turn out to be one place, only the records forget them. Returns how many are in neither.
   */
  async function empty(
    place: string,
    budget: { left: number },
  ): Promise<Result<number, StorageUnavailable>> {
    const store = places.at(place)
    const use = places.at(files().use)
    if (!store || !use) return unavailable(UNKNOWN)
    const proof = `${place} ${files().use} ${files().since}`
    let one = false
    let lost = 0
    for (let after = ''; budget.left > 0;) {
      const page = await records.copiesIn(place, after, Math.min(PAGE, budget.left))
      if (!page.ok) return page
      if (page.value.length === 0) return ok(lost)
      if (apart !== proof) {
        const same = await onePlace(store, use)
        if (!same.ok) return same
        one = same.value
        if (!one) apart = proof
      }
      for (const file of page.value) {
        after = file.id
        budget.left -= 1
        // Another process may have chosen this place again: its copies are then to stay.
        await settings.refresh()
        if (!files().former.includes(place)) return ok(lost)
        if (!one) {
          const from = places.at(file.place)
          if (!from) return unavailable(UNKNOWN)
          if (isWhole(file)) {
            const seen = await holds(from, file.id)
            if (!seen.ok) return seen
            if (!seen.value) {
              // What it holds is the only copy this server knows of.
              const back = await put(file, store, from, file.place)
              if (!back.ok) return back
              if (back.value === 'unfound') {
                lost += 1
                continue
              }
            }
          }
          const here = await holds(store, file.id)
          if (!here.ok) return here
          const age = now().getTime() - new Date(files().since).getTime()
          if (!here.value && age < ELSEWHERE_MS) continue
          const removed = await store.remove(file.id)
          if (!removed.ok) return removed
        }
        const dropped = await records.dropCopy(file.id, place)
        if (!dropped.ok) return dropped
      }
    }
    return ok(lost)
  }

  /** The files of `place` whose bytes are on their way there or being removed from there. */
  async function unsettled(place: string): Promise<Result<StoredFile[], StorageUnavailable>> {
    const found: StoredFile[] = []
    for (let after = ''; ;) {
      const page = await records.due({
        states: ['arriving', 'leaving'],
        before: now(),
        after,
        limit: PAGE,
      })
      if (!page.ok) return page
      found.push(...page.value.filter((file) => file.place === place))
      const end = page.value.at(-1)
      if (end === undefined || page.value.length < PAGE) return ok(found)
      after = end.id
    }
  }

  /**
   * Ends what uploads and removals that stopped half-way left in `place`. An upload may take an
   * hour. What a failed one left is removed twice, a grace apart, since the store may still finish
   * what it began.
   */
  async function settle(place: string, setting: FilesSetting) {
    const found = await unsettled(place)
    if (!found.ok) return found
    const at = now()
    const since = new Date(setting.since).getTime() + graceMs
    for (const file of found.value) {
      const began = file.createdAt.getTime()
      if (file.state === 'arriving' && at.getTime() - began < ARRIVAL_MS) continue
      const seen = file.state === 'leaving' && began >= since
      if (seen && at.getTime() - began < graceMs) continue
      const removed = await places.at(place)?.remove(file.id)
      if (removed && !removed.ok) return removed
      const done = seen
        ? await records.remove(file.id)
        : await records.move(
            file.id,
            { from: [file.state], before: file.createdAt },
            { state: 'leaving', name: '', createdAt: at },
          )
      if (!done.ok) return done
    }
    return ok(undefined)
  }

  /**
   * Forgets a place left, once no record names it. A server that does not find its mark there leaves
   * it to another one, as it does the copies, unless this is `forced`.
   */
  async function forget(place: string, forced = false): Promise<Result<void, StorageUnavailable>> {
    // What is seen here says nothing of a later change that uses this place again.
    const { marks, since } = files()
    const held = await records.held(place)
    if (!held.ok) return held
    if (held.value.named > 0) return ok(undefined)
    const mark = marks[place]
    const store = places.at(place)
    if (mark !== undefined && store) {
      const here = await holds(store, mark)
      const age = now().getTime() - new Date(since).getTime()
      if (here.ok && !here.value && age < ELSEWHERE_MS && !forced) return ok(undefined)
      if (here.ok) await store.remove(mark)
    }
    const forgotten = await settings.change('files', (setting) => {
      if (setting.since !== since || !setting.former.includes(place)) return undefined
      const { [place]: _gone, ...services } = setting.services
      const { [place]: _mark, ...others } = setting.marks
      const former = setting.former.filter((it) => it !== place)
      const over = former.length === 0 && setting.next === null
      return {
        ...setting,
        services,
        former,
        marks: others,
        ...(over ? { missing: 0, problem: null } : {}),
      }
    })
    return forgotten.ok ? ok(undefined) : unkept(forgotten.failure)
  }

  /** Whether this server finds what the one that began the change put in the next place. */
  async function reached({ next, marks }: FilesSetting) {
    const store = next === null ? null : places.at(next)
    if (next === null || !store) return unavailable(UNKNOWN)
    const mark = marks[next]
    return mark === undefined ? ok(true) : holds(store, mark)
  }

  async function follow(): Promise<Result<void, StorageUnavailable>> {
    const { use, next, former, left: behind, since } = files()
    // An upload that began before may still end for as long as one may last.
    const late = now().getTime() - new Date(since).getTime() < ARRIVAL_MS + graceMs
    if (followed === since && !late) return ok(undefined)
    for (const { place } of behind) {
      const lost = await records.lose(place)
      if (!lost.ok) return lost
    }
    for (const place of [use, ...(next === null ? [] : [next]), ...former]) {
      const found = place === HERE ? ok(undefined) : await records.regain(place)
      if (!found.ok) return found
    }
    followed = since
    return ok(undefined)
  }

  async function run(budget: { left: number }): Promise<Result<boolean, StorageUnavailable>> {
    const kept = await follow()
    if (!kept.ok) return kept
    const begun = files()
    const { next, since } = begun
    if (next !== null) {
      const same = await reached(begun)
      if (!same.ok) return same
      if (!same.value) {
        const given = await settings.change('files', (setting) =>
          setting.next === next && setting.marks[next] === begun.marks[next]
            ? { ...(stopped(setting, now()) ?? setting), gaveUp: SEVERAL[next === HERE ? 0 : 1] }
            : undefined,
        )
        const told = given.ok ? ok(undefined) : unkept(given.failure)
        return told.ok ? ok(true) : told
      }
      // A server that does not know this place yet could not remove a file that has a copy there.
      if (now().getTime() - new Date(since).getTime() < SETTINGS_KEPT_MS) return ok(true)
      const looked = await fill(next, budget)
      if (!looked.ok) return looked
      if (looked.value.unfound !== null) {
        const told = await report(looked.value.unfound)
        if (!told.ok) return told
      }
      if (!looked.value.all || !settled(files())) return ok(true)
      const missing = await records.missing(next, '', 1)
      if (!missing.ok) return missing
      if (missing.value.length > 0 && !files().without) return ok(true)
      // New files go there from now on; those that were copied are read from there next.
      const used = await settings.change('files', (setting) =>
        setting.next === next &&
        setting.since === since &&
        (setting.without || missing.value.length === 0)
          ? switched(setting, next, now())
          : undefined,
      )
      if (!used.ok) {
        const unused = unkept(used.failure)
        return unused.ok ? ok(true) : unused
      }
    }
    const setting = files()
    if (setting.next !== null) return ok(true)
    if (setting.former.length === 0) return ok(false)
    // What a process put in the former place just before it knew, and what was copied.
    const looked = await fill(setting.use, budget)
    if (!looked.ok) return looked
    const read = await records.readFrom(setting.use)
    if (!read.ok) return read
    if (!settled(setting)) return ok(true)
    let { unfound } = looked.value
    for (const place of setting.former) {
      const emptied = await empty(place, budget)
      if (!emptied.ok) return emptied
      if (unfound !== null) unfound += emptied.value
      const ended = await settle(place, setting)
      if (!ended.ok) return ended
      if (budget.left <= 0) return ok(true)
      const forgotten = await forget(place)
      if (!forgotten.ok) return forgotten
    }
    const told = unfound === null ? ok(undefined) : await report(unfound)
    return told.ok ? ok(files().former.length > 0) : told
  }

  async function left(place: string) {
    const held = await records.held(files().use)
    if (!held.ok) return held
    const found = await unsettled(place)
    if (!found.ok) return found
    return ok({
      alone: held.value.total - held.value.whole,
      arriving: found.value.filter(({ state }) => state === 'arriving').length,
    })
  }

  /** Has the records forget the copies in `place`, which stay there. */
  async function dropCopies(place: string): Promise<Result<void, StorageUnavailable>> {
    for (;;) {
      const page = await records.copiesIn(place, '', PAGE)
      if (!page.ok) return page
      if (page.value.length === 0) return ok(undefined)
      for (const file of page.value) {
        const dropped = await records.dropCopy(file.id, place)
        if (!dropped.ok) return dropped
      }
    }
  }

  return {
    async step() {
      await sight?.look(false)
      running ??= run({ left: deps.atOnce ?? Number.POSITIVE_INFINITY }).finally(
        () => (running = null),
      )
      const done = await running
      // Kept for the administrators, who may be looking from another process.
      const problem = done.ok ? null : sentence('The place for the files', done.failure.cause)
      if (files().problem !== problem && moving(files()))
        await settings.change('files', (setting) =>
          moving(setting) ? { ...setting, problem } : undefined,
        )
      return done
    },
    follow,
    look: async () => sight?.look(true),
    async apart() {
      await sight?.look(true)
      return deps.server !== undefined && files().apart[deps.server]?.place === files().use
    },
    left,
    async leave(without) {
      const { use, former } = files()
      if (former.length > 0 && !settled(files())) return fail({ _tag: 'TooSoon' })
      const read = await records.readFrom(use)
      if (!read.ok) return read
      for (const place of former) {
        const holding = await left(place)
        if (!holding.ok) return holding
        if (holding.value.alone !== without)
          return fail({ _tag: 'HeldAlone', count: holding.value.alone })
        const given = await records.giveUp(place, use)
        if (!given.ok) return given
        const dropped = await dropCopies(place)
        if (!dropped.ok) return dropped
        const found = await unsettled(place)
        if (!found.ok) return found
        for (const file of found.value) {
          const ended = await records.move(
            file.id,
            { from: ['arriving', 'leaving'] },
            { state: 'leaving', name: '' },
          )
          if (!ended.ok) return ended
          // It may never answer again: what stays there stays, as its copies do.
          await places.at(place)?.remove(file.id)
          const gone = await records.remove(file.id)
          if (!gone.ok) return gone
        }
        const forgotten = await forget(place, true)
        if (!forgotten.ok) return forgotten
      }
      return ok(undefined)
    },
  }
}

/** Why Wica gives a change up: the servers do not reach one place, where it runs or in a bucket. */
const SEVERAL = [
  'This Wica runs on several servers, and one of them does not see the files that another one keeps where it runs. The files stayed where they were. Give these servers one folder in common, or leave the files in an S3 service.',
  'This Wica runs on several servers, and one of them does not find in this bucket what another one put there. The files stayed where they were. Give an address that leads every server to the same bucket.',
] as const
