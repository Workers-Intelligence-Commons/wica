// The folder the web build goes to: `dist/`, or the one `WICA_WEB_OUT` names under `apps/web`,
// such as `dist-space/` for a build under a base path beside the one at the root.

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The path of `inside` in the build's folder. */
export const out = (inside = '') =>
  join(fileURLToPath(new URL('..', import.meta.url)), process.env['WICA_WEB_OUT'] ?? 'dist', inside)
