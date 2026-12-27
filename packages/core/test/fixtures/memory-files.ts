// The files of a Wica under test, whose bytes stay in this process.

import type { FilesOptions } from '../../src/platform/assemble.ts'
import { fail, ok } from '../../src/result.ts'

const down = () => fail({ _tag: 'StorageUnavailable', cause: 'the store is down' } as const)

/** A store of objects in memory, which a test reads and breaks. */
export function memoryFiles(maxBytes = 1_000_000) {
  const held = new Map<string, Uint8Array<ArrayBuffer>>()
  const broken = { put: false, get: false, remove: false }
  return {
    held,
    /** The operations that fail from now on. */
    broken,
    maxBytes,
    objects: {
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
    },
  } satisfies FilesOptions & Record<string, unknown>
}
