// The version of Wica, from the "version" of the repository's package.json, the one place it is
// set. Each application's bundler reads it at build time, so the built server carries it.

import repository from '../../../package.json' with { type: 'json' }

export const WICA_VERSION: string = repository.version
