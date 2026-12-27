// The files of a Wica under test, whose bytes stay in this process.

import type { ObjectStore, Places } from '../../src/files/port.ts'
import { HERE } from '../../src/settings/port.ts'
import { fail, ok } from '../../src/result.ts'

const down = () => fail({ _tag: 'StorageUnavailable', cause: 'the store is down' } as const)

/** The one place of files that never change place. */
export const onePlace = (objects: ObjectStore): Places => ({
  current: () => HERE,
  at: (place) => (place === HERE ? objects : null),
})

/** A store of objects in memory, which a test reads and breaks. */
export function memoryFiles(maxBytes = 1_000_000) {
  const held = new Map<string, Uint8Array<ArrayBuffer>>()
  const broken = { put: false, get: false, remove: false }
  const objects: ObjectStore = {
    async put(key, body) {
      if (broken.put) return down()
      try {
        held.set(key, new Uint8Array(await new Response(body).arrayBuffer()))
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async get(key) {
      if (broken.get) return down()
      const found = held.get(key)
      return ok(found === undefined ? null : new Blob([found]).stream())
    },
    async remove(key) {
      if (broken.remove) return down()
      held.delete(key)
      return ok(undefined)
    },
  }
  return {
    held,
    /** The operations that fail from now on. */
    broken,
    maxBytes: () => maxBytes,
    places: onePlace(objects),
    objects,
  }
}
