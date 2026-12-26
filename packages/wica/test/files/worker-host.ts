// Run by workerd: serves the R2 bucket of its binding through Wica's adapter.

import { type R2Binding, r2Objects } from '../../src/files/adapters/r2/store.ts'
import { objectHost } from './host.ts'

export default {
  fetch: (request: Request, env: { readonly FILES: R2Binding }) =>
    objectHost(r2Objects(env.FILES))(request),
}
