// Whether each server sees the files of the place in use (ADR 0080). The place holds a small object,
// its mark, whose key is in the setting: a server that does not find it there reaches another place
// under the same name, such as a folder of its own, and says so for the administrators. Nothing else
// would, since such a server answers that a file is not there, as for one that was removed.

import {
  APART_AGAIN_MS,
  APART_HEARD_MS,
  type FilesSetting,
  type InstanceSettings,
} from '../settings/port.ts'
import { sentence } from '../told.ts'
import type { FileStore, Places, StoredFile } from './port.ts'
import { holds, leaveWitness } from './proof.ts'

/** How long a server that sees the files goes without looking again. */
const SEEN_MS = 60_000
/** How many files a server looks for where no mark tells it more. */
const SAMPLE = 20

export function createSight(deps: {
  readonly records: Pick<FileStore, 'missing'>
  readonly places: Places
  readonly settings: Pick<InstanceSettings, 'current' | 'change'>
  readonly now: () => Date
  /** The name of this server, for the administrators. */
  readonly server: string
}) {
  const { records, places, settings, now, server } = deps
  const files = () => settings.current().files
  let seenAt = Number.NEGATIVE_INFINITY
  /** What this server said may still be there, from before it started too. */
  let said = true

  /** Says that this server does not see `place`, and why when it could not look; again at times. */
  async function say(place: string, problem: string | null): Promise<void> {
    const told = files().apart[server]
    const at = now()
    const fresh = (it: { readonly at: string }, ms: number) =>
      at.getTime() - new Date(it.at).getTime() < ms
    if (told?.place === place && told.problem === problem && fresh(told, APART_AGAIN_MS)) return
    said = true
    // Another server may write first: this one says it at its next look.
    await settings.change('files', (setting) =>
      setting.use === place
        ? {
            ...setting,
            apart: {
              ...Object.fromEntries(
                Object.entries(setting.apart).filter(([, it]) => fresh(it, APART_HEARD_MS)),
              ),
              [server]: { place, problem, at: at.toISOString() },
            },
          }
        : undefined,
    )
  }

  async function sees(): Promise<void> {
    seenAt = now().getTime()
    if (!said) return
    if (files().apart[server] !== undefined) {
      const kept = await settings.change('files', (setting) => {
        const { [server]: mine, ...apart } = setting.apart
        return mine === undefined ? undefined : { ...setting, apart }
      })
      if (!kept.ok) return
    }
    said = false
  }

  /** How many files there are to look for, and how many of them are in `place` here. */
  async function sample(place: string) {
    // No file is in a place without a name, so these are any files.
    const some = await records.missing('', '', SAMPLE)
    const store = places.at(place)
    if (!some.ok || !store) return null
    const kept = some.value.filter((file: StoredFile) => file.place === place)
    let found = 0
    for (const { id } of kept) {
      const here = await holds(store, id)
      if (!here.ok) return null
      if (here.value) found += 1
    }
    return { asked: kept.length, found }
  }

  /** Marks `place`, unless another server did first. */
  async function mark(place: string, before: string | undefined): Promise<boolean> {
    const store = places.at(place)
    const key = store && (await leaveWitness(store))
    if (!store || !key?.ok) return false
    const kept = await settings.change('files', (setting: FilesSetting) =>
      setting.use === place && setting.marks[place] === before
        ? { ...setting, marks: { ...setting.marks, [place]: key.value } }
        : undefined,
    )
    if (kept.ok && kept.value.marks[place] === key.value) return true
    await store.remove(key.value)
    return false
  }

  return {
    /** Looks whether this server sees the files, `again` even when it did a moment ago. */
    async look(again: boolean): Promise<void> {
      if (!again && now().getTime() - seenAt < SEEN_MS) return
      const { use, marks, next, former, services } = files()
      const store = places.at(use)
      if (!store) return
      const key = marks[use]
      if (key !== undefined) {
        const here = await holds(store, key)
        if (!here.ok) {
          const bucket = services[use]?.bucket
          const what = bucket === undefined ? 'The folder of the files' : `The bucket ${bucket}`
          return say(use, sentence(what, here.failure.cause))
        }
        if (here.value) return sees()
      }
      const some = await sample(use)
      if (some === null) return
      // The mark went, or none was ever left. The server that has the files leaves one: where there
      // are none yet, any server does, once.
      const has = some.asked === 0 ? key === undefined : some.found * 2 > some.asked
      if (!has) return say(use, null)
      // A change of place under way leaves its own.
      if (next !== null || former.length > 0) return
      if (await mark(use, key)) await sees()
    },
  }
}
