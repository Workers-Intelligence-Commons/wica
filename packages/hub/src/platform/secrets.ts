// The secrets module and the master keys that encrypt its data keys (ADR 0013), for the composition
// roots.
export { environmentMasterKey } from '../secrets/adapters/environment/master-key.ts'
export { createSecrets, type SecretsOptions } from '../secrets/secrets.ts'
export { keychainMasterKey, type Keychain } from '../secrets/adapters/keychain/master-key.ts'
export { awsKmsMasterKey } from '../secrets/adapters/aws-kms/master-key.ts'
