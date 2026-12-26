// Builds the service worker that shows the notifications (ADR 0077), which Expo's export does not:
// one plain file beside the page, since a browser loads it by itself. It goes to the build's folder,
// or to `public/` for the development server with `--dev`.

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { out } from './out.ts'

const web = fileURLToPath(new URL('..', import.meta.url))
const built = await Bun.build({
  entrypoints: [join(web, 'src/notifications/worker.ts')],
  format: 'iife',
  minify: true,
})
if (!built.success) throw new AggregateError(built.logs, 'the worker of the notifications')
const target = process.argv.includes('--dev')
  ? join(web, 'public/notifications.js')
  : out('notifications.js')
await Bun.write(target, await built.outputs[0]!.text())
