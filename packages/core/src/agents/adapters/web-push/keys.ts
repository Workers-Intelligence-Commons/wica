// The key pair Wica signs its push requests with (ADR 0077): made the first time it is needed, and
// kept with the secrets, so that nobody has to give one.

import type { SecretMaterial, SecretRef, Secrets } from '../../../secrets/port.ts'
import { fail, ok, type Result } from '../../../result.ts'
import { type KeyPair, type KeysUnavailable, toBase64Url } from './channel.ts'

const REF: SecretRef = { owner: { kind: 'instance' }, name: 'notifications:web-push' }
const PUBLIC = 'publicKey'

const unavailable = (cause: unknown) => fail({ _tag: 'KeysUnavailable', cause } as const)

async function newPair(): Promise<SecretMaterial> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const point = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { kind: 'key', key: d as string, env: { [PUBLIC]: toBase64Url(point) } }
}

/**
 * Reads Wica's key pair, and makes it when there is none, or when no master key opens it any more:
 * the browsers then subscribe again with the new one. Several processes that make it at once end
 * with the same one, which each reads back.
 */
export function webPushKeys(
  secrets: Pick<Secrets, 'material' | 'write' | 'writeFirst'>,
): () => Promise<Result<KeyPair, KeysUnavailable>> {
  return async () => {
    let found = await secrets.material(REF)
    if (!found.ok) {
      const lost = found.failure._tag === 'SecretUnreadable'
      if (!lost && found.failure._tag !== 'SecretNotFound') return unavailable(found.failure)
      const made = await secrets[lost ? 'write' : 'writeFirst'](REF, await newPair())
      if (!made.ok) return unavailable(made.failure)
      found = await secrets.material(REF)
      if (!found.ok) return unavailable(found.failure)
    }
    const kept = found.value
    const publicKey = kept.kind === 'key' ? kept.env?.[PUBLIC] : undefined
    return kept.kind === 'key' && publicKey !== undefined
      ? ok({ publicKey, privateKey: kept.key })
      : unavailable('the secret holds no key pair')
  }
}
