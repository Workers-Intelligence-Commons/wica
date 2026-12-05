// SLH-DSA is in no WebCrypto yet, and among the runtimes only Node's `node:crypto` offers it: Bun
// does not. Where the runtime lacks it, the suite answers `SuiteUnavailable`.

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto'
import { hybridSuite, MalformedKey, type SignatureAlgorithm } from './hybrid.ts'
import type { Suite } from './port.ts'
import { ed25519, x25519MlKem1024 } from './webcrypto.ts'

class Unsupported extends Error {
  override name = 'NotSupportedError'
}

function nodeSignature(type: 'slh-dsa-sha2-128s'): SignatureAlgorithm {
  let supported: boolean | undefined
  const requireSupport = () => {
    if (supported === undefined) {
      try {
        generateKeyPairSync(type as Parameters<typeof generateKeyPairSync>[0] as 'ed25519')
        supported = true
      } catch {
        supported = false
      }
    }
    if (!supported) throw new Unsupported(`this runtime has no ${type}`)
  }
  const read = (make: () => KeyObject) => {
    try {
      const key = make()
      if (key.asymmetricKeyType !== type) throw new Error(`not a ${type} key`)
      return key
    } catch (error) {
      throw new MalformedKey(`not a ${type} key`, { cause: error })
    }
  }
  return {
    name: type,
    async generate() {
      requireSupport()
      const pair = generateKeyPairSync(type as 'ed25519')
      return {
        publicKey: new Uint8Array(pair.publicKey.export({ format: 'der', type: 'spki' })),
        privateKey: new Uint8Array(pair.privateKey.export({ format: 'der', type: 'pkcs8' })),
      }
    },
    async sign(privateKey, message) {
      requireSupport()
      const key = read(() =>
        createPrivateKey({ key: Buffer.from(privateKey), format: 'der', type: 'pkcs8' }),
      )
      return new Uint8Array(sign(null, message, key))
    },
    async verify(publicKey, message, signature) {
      requireSupport()
      const key = read(() =>
        createPublicKey({ key: Buffer.from(publicKey), format: 'der', type: 'spki' }),
      )
      try {
        return verify(null, message, key, signature)
      } catch {
        return false
      }
    },
  }
}

/**
 * The signature suite whose post-quantum half rests on hash functions only: Ed25519 with
 * SLH-DSA-SHA2-128s, and the same key exchange as the default suite.
 */
export const slhDsaSuite: Suite = hybridSuite(
  'ed25519+slh-dsa-sha2-128s/x25519+ml-kem-1024',
  ed25519,
  nodeSignature('slh-dsa-sha2-128s'),
  x25519MlKem1024,
)
