import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fail, ok } from '../../result.ts'
import type { KeyStore } from '../port.ts'

const safeId = (id: string) => /^[\w-]+$/.test(id)

/**
 * Keys in files that only the person can read, in `folder`. A key file that others can read is
 * refused, as SSH refuses such a key.
 */
export function fileKeyStore(folder: string): KeyStore {
  const pathOf = (id: string) => {
    if (!safeId(id)) throw new Error(`a key identifier is letters, digits, - and _: ${id}`)
    return join(folder, `${id}.key`)
  }
  return {
    kind: 'file',
    async put(id, privateKey) {
      try {
        const path = pathOf(id)
        await mkdir(folder, { recursive: true, mode: 0o700 })
        await chmod(folder, 0o700)
        // Written aside then renamed, so a crash never leaves half a key under `id`.
        const temporary = `${path}.${crypto.randomUUID()}.tmp`
        await writeFile(temporary, privateKey, { mode: 0o600, flag: 'wx' })
        await rename(temporary, path)
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'KeyStoreUnavailable', cause })
      }
    },
    async get(id) {
      try {
        const path = pathOf(id)
        const info = await stat(path).catch((error: { code?: string }) => {
          if (error.code === 'ENOENT') return null
          throw error
        })
        if (info === null) return ok(null)
        if ((info.mode & 0o077) !== 0) return fail({ _tag: 'KeyExposed', path })
        return ok(new Uint8Array(await readFile(path)))
      } catch (cause) {
        return fail({ _tag: 'KeyStoreUnavailable', cause })
      }
    },
    async remove(id) {
      try {
        await rm(pathOf(id), { force: true })
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'KeyStoreUnavailable', cause })
      }
    },
  }
}
