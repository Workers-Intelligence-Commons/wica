// Names for what Wica counts, such as an email address or a network address, that say nothing to
// whoever reads the storage: they are made with a key kept with the secrets, so that trying every
// address finds none.

import { fail, ok, type Result } from '../result.ts'
import type { SecretRef, Secrets } from '../secrets/port.ts'
import type { StorageFailure } from './port.ts'
import { base64Url, hex } from './tokens.ts'

/** The blind name of a text, the same each time. */
export type Blind = (text: string) => Promise<Result<string, StorageFailure>>

const REF: SecretRef = { owner: { kind: 'instance' }, name: 'sign-in:names' }
const encoder = new TextEncoder()

/** Blinds with `key`, in base64url or any other text. */
export function blindWith(key: string): Blind {
  const made = crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return async (text) =>
    ok(hex(new Uint8Array(await crypto.subtle.sign('HMAC', await made, encoder.encode(text)))))
}

/**
 * Blinds with Wica's own key, made the first time it is needed, or when no master key opens it any
 * more. Several servers that make it at once end with the same one, which each reads back.
 */
export function wicaBlind(secrets: Pick<Secrets, 'material' | 'write' | 'writeFirst'>): Blind {
  let known: Blind | null = null
  const read = async (): Promise<Result<Blind, StorageFailure>> => {
    let found = await secrets.material(REF)
    if (!found.ok) {
      const lost = found.failure._tag === 'SecretUnreadable'
      if (!lost && found.failure._tag !== 'SecretNotFound')
        return fail({ _tag: 'StorageUnavailable', cause: found.failure })
      const key = base64Url(crypto.getRandomValues(new Uint8Array(32)))
      const made = await secrets[lost ? 'write' : 'writeFirst'](REF, { kind: 'key', key })
      if (!made.ok) return fail({ _tag: 'StorageUnavailable', cause: made.failure })
      found = await secrets.material(REF)
      if (!found.ok) return fail({ _tag: 'StorageUnavailable', cause: found.failure })
    }
    return found.value.kind === 'key'
      ? ok(blindWith(found.value.key))
      : fail({ _tag: 'StorageUnavailable', cause: 'the secret holds no key' })
  }
  return async (text) => {
    if (known === null) {
      const made = await read()
      if (!made.ok) return made
      known = made.value
    }
    return known(text)
  }
}
