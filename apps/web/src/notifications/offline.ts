// The interface kept by the service worker, so that Wica opens without a network once it was opened
// with one (ADR 0105). It keeps files of the web build and nothing else: no answer of Wica, whose
// API may share this origin, and not the closed frame's document (ADR 0059), which goes to the
// network untouched. A build has its own cache, and an online page always comes from the network.

import { serverFirstSegments } from '@workers-intelligence-commons/wica-client/api'

/** The web build the worker was made with (scripts/worker.ts). */
export type Build = {
  readonly version: string
  /** What the page needs to open, by its path in the build. */
  readonly first: readonly string[]
  /** The folders that hold only files of the build, each kept once the page asked for it. */
  readonly folders: readonly string[]
}
declare const WICA_BUILD: Build | null
/** `null` in the development server, which keeps nothing. */
const BUILT = WICA_BUILD

const PREFIX = 'wica-interface:'
/** The base path is in the name, because the caches of an origin are shared by all its paths. */
const familyOf = (scope: string) => `${PREFIX}${new URL(scope).pathname}:`
const cacheOf = (scope: string, { version }: Build) => caches.open(`${familyOf(scope)}${version}`)

/** How long the network has to bring the page before the kept one shows. */
const PATIENCE_MS = 5000

const isHtml = (response: Response) =>
  response.headers.get('content-type')?.includes('text/html') === true

/** Keeps what the page needs to open; the page itself last, so that a kept page always opens. */
export async function keepInterface(scope: string) {
  if (BUILT === null) return
  const cache = await cacheOf(scope, BUILT)
  if ((await cache.match(scope)) !== undefined) return
  const root = scope.replace(/\/$/u, '')
  await Promise.all(
    BUILT.first.map(async (path) => {
      const address = `${root}${path}`
      if ((await cache.match(address)) !== undefined) return
      const file = await fetch(address, { cache: 'no-cache' })
      // A host answers a file it does not have with the page.
      if (file.status !== 200 || isHtml(file)) throw new Error(`${path} was not served`)
      await cache.put(address, file)
    }),
  )
  const page = await fetch(scope, { cache: 'no-cache', headers: { accept: 'text/html' } })
  // A browser refuses to open a page from an answer that was redirected.
  if (page.status !== 200 || page.redirected || !isHtml(page))
    throw new Error('the page was not served')
  await cache.put(scope, page)
}

/** Forgets the earlier builds, once this one can open the page. */
export async function leaveEarlier(scope: string) {
  if (BUILT === null) return
  const own = `${familyOf(scope)}${BUILT.version}`
  if ((await (await cacheOf(scope, BUILT)).match(scope)) === undefined) return
  for (const name of await caches.keys())
    if (name.startsWith(familyOf(scope)) && name !== own) await caches.delete(name)
}

/** The page as it is kept, from an earlier build when this one could not be. */
async function keptPage(scope: string, build: Build): Promise<Response | undefined> {
  const own = await (await cacheOf(scope, build)).match(scope)
  if (own !== undefined) return own
  for (const name of await caches.keys()) {
    const found = name.startsWith(familyOf(scope))
      ? await (await caches.open(name)).match(scope)
      : undefined
    if (found !== undefined) return found
  }
  return undefined
}

async function openPage(request: Request, scope: string, build: Build): Promise<Response> {
  const network = fetch(request)
  const late = new Promise<undefined>((resolve) => setTimeout(resolve, PATIENCE_MS))
  const came = await Promise.race([network.catch(() => undefined), late])
  return came ?? (await keptPage(scope, build)) ?? network
}

async function openFile(request: Request, scope: string, build: Build): Promise<Response> {
  const cache = await cacheOf(scope, build)
  const kept = await cache.match(request.url)
  if (kept !== undefined) return kept
  try {
    const file = await fetch(request)
    if (file.status === 200 && file.type === 'basic' && !isHtml(file))
      await cache.put(request.url, file.clone()).catch(() => undefined)
    return file
  } catch (failure) {
    // The page may be the one of an earlier build.
    const earlier = await caches.match(request.url)
    if (earlier !== undefined) return earlier
    throw failure
  }
}

/** The answer of the worker to `request`, `null` to leave it to the network. */
export function answerTo(
  request: Request,
  scope: string,
  meanwhile: (work: Promise<unknown>) => void,
): Promise<Response> | null {
  const root = scope.replace(/\/$/u, '')
  const [address = ''] = request.url.split(/[?#]/u)
  if (BUILT === null || request.method !== 'GET') return null
  if (address !== root && !address.startsWith(`${root}/`)) return null
  const path = address.slice(root.length)
  if (request.mode === 'navigate') {
    if (request.destination !== 'document' || path === '/page-frame.html') return null
    const [, first = ''] = path.split('/')
    const isServers = (serverFirstSegments as readonly string[]).includes(first)
    if (isServers && path !== '/oauth/consent') return null
    meanwhile(keepInterface(scope).catch(() => undefined))
    return openPage(request, scope, BUILT)
  }
  return BUILT.first.includes(path) || BUILT.folders.some((folder) => path.startsWith(folder))
    ? openFile(request, scope, BUILT)
    : null
}
