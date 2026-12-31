// Writes the policies the interface's host sends with its files (ADR 0042) into the build, as
// Cloudflare's `_headers` file reads them: the Content-Security-Policy of every path of the
// interface, for the server `WICA_SERVER_URL` names. The one closed frame's own document (ADR 0059)
// goes without it: it carries the policy of the pages it shows, and the interface frames it.

import { serverAddressSetting } from '../app.config.ts'
import { out } from './out.ts'
import { contentSecurityPolicy } from './csp.ts'

const policy = contentSecurityPolicy(serverAddressSetting(process.env['WICA_SERVER_URL']))
await Bun.write(
  out('_headers'),
  `/*\n  Content-Security-Policy: ${policy}\n\n/page-frame.html\n  ! Content-Security-Policy\n`,
)
