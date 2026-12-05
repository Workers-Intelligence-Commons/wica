// The interface's web build, as the Expo export writes it: its files as they are, and its
// `index.html` for any other address, which the interface's router then reads.

import { stat } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'
import { Hono } from 'hono'

const MISSING =
  'The web interface is not built. Build it with: bun run --filter @workers-intelligence-commons/wica-web build'

const isFile = (path: string) =>
  stat(path).then(
    (found) => found.isFile(),
    () => false,
  )

const pathOf = (base: string, pathname: string) => {
  try {
    return normalize(join(base, decodeURIComponent(pathname)))
  } catch {
    return null
  }
}

export function webBuild(root: string): Hono {
  const base = normalize(root)
  const inside = (path: string) =>
    path === base || path.startsWith(base.endsWith(sep) ? base : base + sep)
  return new Hono().get('*', async (c) => {
    const wanted = pathOf(base, new URL(c.req.url).pathname)
    if (wanted !== null && inside(wanted) && (await isFile(wanted)))
      return new Response(Bun.file(wanted))
    const index = Bun.file(join(base, 'index.html'))
    if (await index.exists())
      return new Response(index, { headers: { 'content-type': 'text/html' } })
    return c.text(MISSING, 404)
  })
}
