// Builds the service worker, which shows the notifications (ADR 0077) and keeps the interface for a
// page opened without a network (ADR 0105). Expo's export does not: it is one plain file beside the
// page, since a browser loads it by itself. It goes to the build's folder, and names the files of
// that build, so it is built last; or it goes to `public/` for the development server with `--dev`,
// where it keeps none.

import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { basePathSetting } from '../app.config.ts'
import type { Build } from '../src/notifications/offline.ts'
import { out } from './out.ts'

const web = fileURLToPath(new URL('..', import.meta.url))
const isDev = process.argv.includes('--dev')

/** What the worker keeps of the build in the build's folder. */
async function builtInterface(): Promise<Build> {
  const entries = await readdir(out(), { recursive: true, withFileTypes: true })
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(out().length))
    .map((path) => path.replaceAll('\\', '/').replace(/^\/*/u, '/'))
    .filter((path) => path !== '/notifications.js')
    .toSorted()
  // Some files keep their name from one build to the next, so what they hold names the build.
  const hasher = new Bun.CryptoHasher('sha256')
  for (const path of files) hasher.update(path).update(await Bun.file(out(path)).bytes())
  const page = await Bun.file(out('index.html')).text()
  const base = basePathSetting(process.env['WICA_BASE_PATH'])
  const named = [...page.matchAll(/(?:href|src)="(\/[^/"][^"]*)"/gu)].map(([, path]) =>
    path!.slice(base.length),
  )
  const fonts = files.filter((path) => path.startsWith('/_expo/') && path.endsWith('.woff2'))
  // Streamdown asks for this one only once a reply holds code. Without it the whole reply shows as
  // its source, and a page opened once has never asked for it.
  const code = files.filter((path) => /\/highlighted-body-[^/]*\.js$/u.test(path))
  if (code.length === 0) throw new Error('the build has no file that draws the code of a reply')
  return {
    version: hasher.digest('hex').slice(0, 16),
    first: [...new Set([...named, ...fonts, ...code])].filter((path) => files.includes(path)),
    folders: entries
      .filter((entry) => entry.isDirectory() && join(entry.parentPath, '.') === join(out(), '.'))
      .map(({ name }) => `/${name}/`),
  }
}

const built = await Bun.build({
  entrypoints: [join(web, 'src/notifications/worker.ts')],
  format: 'iife',
  minify: true,
  define: { WICA_BUILD: JSON.stringify(isDev ? null : await builtInterface()) },
})
if (!built.success) throw new AggregateError(built.logs, 'the service worker')
const target = isDev ? join(web, 'public/notifications.js') : out('notifications.js')
await Bun.write(target, await built.outputs[0]!.text())
