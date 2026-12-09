// The secrets module and the master keys that encrypt its data keys (ADR 0013), for the composition
// roots.
export { environmentMasterKey } from '../secrets/adapters/environment/master-key.ts'
export { createSecrets, type SecretsOptions } from '../secrets/secrets.ts'
export { keychainMasterKey, type Keychain } from '../secrets/adapters/keychain/master-key.ts'
export { awsKmsMasterKey } from '../secrets/adapters/aws-kms/master-key.ts'
export { rawMasterKey } from '../secrets/adapters/raw-master-key.ts'

import { ownerId } from '../orgs/port.ts'
import type { Secrets } from '../secrets/port.ts'

/**
 * Encrypts again with the current master key the data keys an older one encrypted, as a server does
 * when it starts, so that the older keys can then be removed from the settings. `report` gets one
 * line when something was done or could not be.
 */
export async function rewrapDataKeysAtStart(
  secrets: Pick<Secrets, 'rewrapDataKeys'>,
  report: (line: string) => void,
): Promise<void> {
  const done = await secrets.rewrapDataKeys()
  if (!done.ok) {
    report(`Could not encrypt the secrets' data keys again: ${done.failure._tag}.`)
    return
  }
  const { rewrapped, unreadable } = done.value
  if (rewrapped > 0) report(`Encrypted ${rewrapped} data keys again with the current master key.`)
  if (unreadable.length > 0) {
    const names = unreadable.map(
      (ref) => `${ref.owner.kind}:${ownerId(ref.owner) ?? ''}/${ref.name}`,
    )
    report(`No master key opens these secrets, which stay unreadable: ${names.join(', ')}.`)
  }
}
