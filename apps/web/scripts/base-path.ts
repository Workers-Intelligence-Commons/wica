// Puts the base path of the build (ADR 0041) in front of the addresses the page's template names
// itself, its icons, which Expo copies from `public/index.html` without changing them.

import { fileURLToPath } from 'node:url'
import { basePathSetting } from '../app.config.ts'

const base = basePathSetting(process.env['WICA_BASE_PATH'])
if (base !== '') {
  const page = fileURLToPath(new URL('../dist/index.html', import.meta.url))
  const html = await Bun.file(page).text()
  // Expo already gave its own scripts and stylesheets the base path.
  const named = (path: string) => path === base || path.startsWith(`${base}/`)
  await Bun.write(
    page,
    html.replaceAll(/(href|src)="(\/[^/"][^"]*)"/gu, (all, attribute: string, path: string) =>
      named(path) ? all : `${attribute}="${base}${path}"`,
    ),
  )
}
