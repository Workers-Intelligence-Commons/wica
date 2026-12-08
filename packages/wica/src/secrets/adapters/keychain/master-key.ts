import { randomKey, toBase64 } from '../../envelope.ts'
import type { MasterKey } from '../../port.ts'
import { decodeRawKey, rawMasterKey } from '../raw-master-key.ts'

/** The system keychain, in the shape of `Bun.secrets`. */
export interface Keychain {
  get(entry: { service: string; name: string }): Promise<string | null>
  set(entry: { service: string; name: string; value: string }): Promise<void>
}

/**
 * The master key of the local server, kept in the system keychain under `service` and `name`. The
 * first use creates it there.
 */
export function keychainMasterKey(options: {
  readonly keychain: Keychain
  readonly service: string
  readonly name: string
}): MasterKey {
  const { keychain, service, name } = options
  return rawMasterKey(async () => {
    const stored = await keychain.get({ service, name })
    if (stored !== null) return [decodeRawKey(stored, `The keychain entry ${service}/${name}`)]
    const created = randomKey()
    await keychain.set({ service, name, value: toBase64(created) })
    return [created]
  })
}
