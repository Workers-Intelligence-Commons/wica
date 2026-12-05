// The secrets module and the master keys that encrypt its data keys (ADR 0013), for the composition
// roots.
export { environmentMasterKey } from '../secrets/adapters/environment/master-key.ts'
export { createSecrets, type SecretsOptions } from '../secrets/secrets.ts'
