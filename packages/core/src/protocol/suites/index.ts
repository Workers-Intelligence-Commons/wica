import type { Suite } from './port.ts'
import { defaultSuite } from './webcrypto.ts'

export type { ExchangeOffer, KeyExchange, KeyPair, Suite, SuiteFailure } from './port.ts'
export { hybridSuite, type SignatureAlgorithm } from './hybrid.ts'
export { defaultSuite, ed25519, mlDsa65, webSignature, x25519MlKem1024 } from './webcrypto.ts'

/** The suites that need only WebCrypto. `./suites/node` adds the SLH-DSA suite where Node runs. */
export const webSuites: readonly Suite[] = [defaultSuite]
