import { fail, ok } from '../../result.ts'
import { aesKey, fromBase64, keyFingerprint, open, seal } from '../envelope.ts'
import type { MasterKey } from '../port.ts'

// Authenticated with each wrapped data key, so a data key cannot pass for another kind of value.
const context = 'wica secrets data key'

type Loaded = { readonly id: string; readonly key: CryptoKey }

/**
 * A master key made of raw AES-256 keys that the hub holds: `load` gives the current key first,
 * then the older ones it can still unwrap with. The key ids are fingerprints of the keys.
 */
export function rawMasterKey(load: () => Promise<readonly Uint8Array<ArrayBuffer>[]>): MasterKey {
  let loaded: Promise<readonly Loaded[]> | undefined
  const keys = async () => {
    loaded ??= load().then((raws) =>
      Promise.all(
        raws.map(async (raw) => ({ id: await keyFingerprint(raw), key: await aesKey(raw) })),
      ),
    )
    try {
      return await loaded
    } catch (error) {
      // A keychain that failed may answer next time.
      loaded = undefined
      throw error
    }
  }
  const current = async () => {
    const [first] = await keys()
    if (first === undefined) throw new Error('no master key was given')
    return first
  }
  return {
    async currentId() {
      try {
        return ok((await current()).id)
      } catch (cause) {
        return fail({ _tag: 'MasterKeyUnavailable', cause })
      }
    },
    async wrap(dataKey) {
      try {
        const { id, key } = await current()
        const sealed = await seal(key, new Uint8Array(dataKey), context)
        return ok({ masterKeyId: id, wrapped: `${sealed.nonce}.${sealed.ciphertext}` })
      } catch (cause) {
        return fail({ _tag: 'MasterKeyUnavailable', cause })
      }
    },
    async unwrap({ masterKeyId, wrapped }) {
      let found: Loaded | undefined
      try {
        found = (await keys()).find((k) => k.id === masterKeyId)
      } catch (cause) {
        return fail({ _tag: 'MasterKeyUnavailable', cause })
      }
      if (found === undefined) return fail({ _tag: 'UnknownMasterKey', masterKeyId })
      const [nonce = '', ciphertext = ''] = wrapped.split('.')
      try {
        return ok(await open(found.key, { nonce, ciphertext }, context))
      } catch (cause) {
        return fail({ _tag: 'WrappedKeyRejected', cause })
      }
    },
  }
}

/** Reads a 32-byte key given in base64, or throws a message that names where it came from. */
export function decodeRawKey(base64: string, source: string): Uint8Array<ArrayBuffer> {
  let raw: Uint8Array<ArrayBuffer>
  try {
    raw = fromBase64(base64)
  } catch {
    throw new TypeError(`${source} is not base64.`)
  }
  if (raw.length !== 32) throw new TypeError(`${source} must be 32 bytes in base64.`)
  return raw
}
