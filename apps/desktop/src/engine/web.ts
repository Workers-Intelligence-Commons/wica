// The interface's web build, as the Expo export writes it: its files as they are, and its
// `index.html` for any other address, which the interface's router then reads.

import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'
import { Hono } from 'hono'
import { getMimeType } from 'hono/utils/mime'

const MISSING = 'The web interface is not built. Build it with: bun run --cwd apps/web build'

/** The file at `path` as an answer, or `null` when no file is there. */
async function file(path: string): Promise<Response | null> {
  const found = await stat(path).catch(() => null)
  if (!found?.isFile()) return null
  const body: unknown = Readable.toWeb(createReadStream(path))
  return new Response(body as ConstructorParameters<typeof Response>[0], {
    headers: {
      'content-type': getMimeType(path) ?? 'application/octet-stream',
      'content-length': String(found.size),
    },
  })
}

/** The web build in the folder `root`. */
export function webBuild(root: string): Hono {
  const base = normalize(root)
  const inside = (path: string) => path.startsWith(base.endsWith(sep) ? base : base + sep)
  return new Hono().get('*', async (c) => {
    let wanted: string | null = null
    try {
      wanted = normalize(join(base, decodeURIComponent(new URL(c.req.url).pathname)))
    } catch {}
    const served = wanted !== null && inside(wanted) ? await file(wanted) : null
    return served ?? (await file(join(base, 'index.html'))) ?? c.text(MISSING, 404)
  })
}
