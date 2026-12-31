import { accessStore } from '../../src/authz/adapters/access.ts'
import { count } from 'drizzle-orm'
import { lostAccess } from '../../src/auth/access.ts'
import { sqliteAuthStores } from '../../src/auth/adapters/sqlite/store.ts'
import { people } from '../../src/auth/adapters/sqlite/schema.ts'
import type { Browser, WicaRoutes } from '../../src/auth/conformance.ts'
import type { AuthStores, SignIn, SignUpMode } from '../../src/auth/port.ts'
import { type AuthMode, authentication, identityRoutes } from '../../src/auth/routes.ts'
import type { ScimSetting } from '../../src/auth/port.ts'
import { authServices, type AuthServicesOptions } from '../../src/auth/services.ts'
import { Hono } from 'hono'
import { fixedRolesAuthorization } from '../../src/authz/adapters/fixed-roles/authorization.ts'
import { rightsOf } from '../../src/authz/port.ts'
import { sqliteCallStore } from '../../src/services/adapters/sqlite/store.ts'
import { serviceEntry } from '../../src/services/port.ts'
import { createServices } from '../../src/services/services.ts'
import { callerOfProgram } from '../../src/services.ts'
import { ok } from '../../src/result.ts'
import type { SqliteDatabase } from '../../src/storage.ts'
import { sqliteOrgStore } from '../../src/orgs/adapters/sqlite/store.ts'
import type { OrgStore } from '../../src/orgs/port.ts'
import { databases } from '../storage.ts'
import { permissionStore } from '../../src/permissions/adapters/store.ts'
import { deciding } from '../../src/permissions/deciding.ts'

export const WICA = 'https://wica.test'

/** Something that answers requests: Wica, or a fake provider. */
export type Site = (request: Request) => Response | Promise<Response>

/**
 * A browser over sites, by host: it keeps the cookies each answer sets for its host and path, and
 * sends them back, as a person's browser does. It sends `Origin` on POST, as browsers do.
 */
export function browserOf(sites: Record<string, Site>): Browser & {
  /** Follows redirects, up to the first answer that is not one or leaves the known sites. */
  follow(request: Request): Promise<Response>
} {
  const jar = new Map<string, { value: string; host: string; path: string }>()
  const self = {
    async fetch(request: Request) {
      const url = new URL(request.url)
      const site = sites[url.host]
      if (site === undefined) throw new Error(`no fake site for ${url.host}`)
      const headers = new Headers(request.headers)
      const cookies = [...jar.entries()]
        .filter(([, c]) => c.host === url.host && url.pathname.startsWith(c.path))
        .map(([name, c]) => `${name}=${encodeURIComponent(c.value)}`)
      if (cookies.length > 0) headers.set('cookie', cookies.join('; '))
      if (request.method === 'POST' && !headers.has('origin')) headers.set('origin', url.origin)
      const response = await site(new Request(request, { headers }))
      for (const line of response.headers.getSetCookie()) {
        const [pair = '', ...attributes] = line.split(';').map((part) => part.trim())
        const [name = '', ...value] = pair.split('=')
        const path = attributes.find((a) => a.toLowerCase().startsWith('path='))?.slice(5) ?? '/'
        const expired = attributes.some((a) => a.toLowerCase() === 'max-age=0')
        if (expired) jar.delete(name)
        else jar.set(name, { value: decodeURIComponent(value.join('=')), host: url.host, path })
      }
      return response
    },
    cookie() {
      return [...jar.entries()].map(([name, c]) => `${name}=${c.value}`).join('; ')
    },
    async follow(request: Request) {
      let response = await self.fetch(request)
      for (let hops = 0; hops < 10; hops++) {
        const location = response.headers.get('location')
        if (response.status < 300 || response.status >= 400 || location === null) return response
        const next = new URL(location, request.url)
        if (sites[next.host] === undefined) return response
        response = await self.fetch(new Request(next))
      }
      throw new Error('too many redirects')
    },
  }
  return self
}

export type TestWica = {
  readonly wica: WicaRoutes
  readonly stores: AuthStores
  readonly orgs: OrgStore
  readonly db: SqliteDatabase
  readonly fetch: Site
  /** How people come in; `null` on a Wica of one person. */
  readonly signIn: SignIn | null
}

/**
 * A server with only its authentication routes, on a fresh in-memory SQLite database. Anyone
 * creates an account on it unless `signUp` says otherwise (ADR 0036).
 */
export async function testWica(
  mode:
    | Extract<AuthMode, { kind: 'single-person' }>
    | ((stores: AuthStores, db: SqliteDatabase, now: () => Date) => SignIn),
  now: () => Date = () => new Date(),
  options: {
    signUp?: SignUpMode
    /** What the administrators set about the directory of an SSO. */
    scim?: ScimSetting
    /** The storage of a server that ran before, instead of an empty one. */
    db?: SqliteDatabase
    /** The interface's public address, when it is not at Wica's root (ADR 0041). */
    interfaceAddress?: string
    /** Where a request comes from, as the platform's proxy says. */
    clientAddress?: (request: Request) => string | undefined
    /** Where the notifications of people go, on a Wica where agents live. */
    notified?: AuthServicesOptions['notified']
  } = {},
): Promise<TestWica> {
  const db = options.db ?? (await databases.sqlite()).db
  const stores = sqliteAuthStores(db)
  await stores.signUp.setMode(options.signUp ?? 'open', now())
  const resolved: AuthMode =
    typeof mode === 'function' ? { kind: 'sign-in', signIn: mode(stores, db, now) } : mode
  const orgs = sqliteOrgStore(db, undefined, lostAccess(stores.people))
  const { routes, authenticator } = authentication({
    stores,
    orgs,
    mode: resolved,
    now,
    ...(options.clientAddress ? { clientAddress: options.clientAddress } : {}),
    ...(options.scim ? { scim: () => options.scim ?? null } : {}),
    ...(options.interfaceAddress ? { interfaceAddress: options.interfaceAddress } : {}),
  })
  const signIn = resolved.kind === 'sign-in' ? resolved.signIn : null
  const rights = rightsOf(
    fixedRolesAuthorization({
      orgs,
      access: accessStore(db),
      guest: (personId) => stores.people.isGuest(personId),
      deactivated: async () => ok(false),
    }),
    orgs,
  )
  const permissions = permissionStore(db)
  const services = createServices({
    services: authServices({
      stores,
      signIn,
      rights,
      now,
      permissions,
      ...(options.notified ? { notified: options.notified } : {}),
    }),
    calls: sqliteCallStore(db),
    rights,
    callerOf: async () => null,
    approves: async () => false,
    countAnswer: async () => ok(true),
    manage: async () => false,
    placementOf: async () => ok(null),
    reached: async () => new Set<string>(),
    permissions: deciding({ store: permissions }),
    now,
    nameOf: async () => null,
    newId: () => crypto.randomUUID(),
  })
  const entry = serviceEntry(services, callerOfProgram)
  const app = new Hono()
    .route('/auth', identityRoutes({ authenticator, entry, own: signIn?.way === 'wica' }))
    .route('/', routes)
  const fetch: Site = (request) => app.fetch(request)
  const wica: WicaRoutes = {
    fetch: async (request) => fetch(request),
    async personOf(browser) {
      const response = await browser.fetch(new Request(`${WICA}/auth/session`))
      if (response.status !== 200) return null
      const body = (await response.json()) as { principal: { personId?: string } }
      return body.principal.personId ?? null
    },
    async deactivate(personId) {
      await stores.people.setDeactivated(personId, { at: now(), by: 'scim' })
      await stores.sessions.closeAll(personId)
    },
    async countPeople() {
      const [row] = await db.select({ n: count() }).from(people)
      return row?.n ?? 0
    },
  }
  return { wica, stores, orgs, db, fetch, signIn }
}
