import type { MasterKey } from '../../port.ts'
import { decodeRawKey, rawMasterKey } from '../raw-master-key.ts'

/**
 * The master key given in the environment, as 32 bytes in base64. `previous` holds the keys it
 * replaced, until `rewrapDataKeys` has moved every data key to `current`. It throws at once when a
 * key is malformed, so a misconfigured server does not start.
 */
export function environmentMasterKey(keys: {
  readonly current: string
  readonly previous?: readonly string[]
}): MasterKey {
  const raws = [
    decodeRawKey(keys.current, 'The master key'),
    ...(keys.previous ?? []).map((key, i) => decodeRawKey(key, `Previous master key ${i + 1}`)),
  ]
  return rawMasterKey(async () => raws)
}
