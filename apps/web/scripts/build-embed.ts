// Builds the guest chat other sites hold (ADR 0029) into the web build, which every platform serves:
// Wica then serves it at `/embed/wica-guest-chat.js`. It is a classic script, so another site loads
// it without asking Wica for cross-site headers.

import { fileURLToPath } from 'node:url'
import { out } from './out.ts'

const built = await Bun.build({
  entrypoints: [
    fileURLToPath(import.meta.resolve('@workers-intelligence-commons/wica-guest-chat/element')),
  ],
  outdir: out('embed/'),
  naming: 'wica-guest-chat.js',
  format: 'iife',
  target: 'browser',
  minify: true,
})
if (!built.success) {
  for (const log of built.logs) console.error(log)
  process.exit(1)
}
