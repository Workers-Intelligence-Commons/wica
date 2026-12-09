// The version of Wica, from the "version" of the repository's package.json, the one place it is
// set. The web export reads it at build time.

import repository from '../../../package.json'

export const WICA_VERSION: string = repository.version
