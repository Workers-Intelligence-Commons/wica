import { type Context, Hono } from 'hono'
import {
  type Clock,
  clearSession,
  createAuthenticator,
  guestPersonId,
  openSession,
  sessionOf,
} from './authenticator.ts'
import { LINK_COOKIE, setCookie } from './cookies.ts'
import { oauthServerRoutes } from './oauth-server.ts'
import { type AuthPages, defaultPages } from './pages.ts'
import {
  ALL_RIGHTS,
  type Authenticator,
  type AuthStores,
  type Principal,
  type SignInMethod,
  within,
} from './port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { type ScimOptions, scimRoutes } from './scim.ts'
import { signInContext } from './sign-in.ts'
import { hashToken, PREFIX, randomToken, sameSecret } from './tokens.ts'

/**
 * How people prove who they are. A single-person instance (ADR 0003) has one person and no sign-in:
 * the command line opens it with a launch token. Any other server signs people in with the methods
 * its operator turned on. Guests, API keys and the OAuth server exist in both.
 */
export type AuthMode =
  | { readonly kind: 'single-person'; readonly launchToken: string; readonly name?: string }
  | {
      readonly kind: 'sign-in'
      readonly methods: readonly SignInMethod[]
      readonly scim?: ScimOptions
    }

export type AuthOptions = {
  readonly stores: AuthStores
  /** Where SCIM keeps the directory's groups and the roles they give; absent, SCIM has no groups. */
  readonly orgs?: OrgStore
  readonly mode: AuthMode
  readonly now: Clock
  readonly pages?: Partial<AuthPages>
  /** The interface's public address, when it is not at the root of Wica's origin (ADR 0041). */
  readonly interfaceAddress?: string
}

/** The single person's identifier on a single-person instance. */
export const SOLE_PERSON = 'local'

const NAME_MAX = 100
const nameOf = (value: unknown) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= NAME_MAX
    ? value.trim()
    : null

const failed = (c: Context) => c.json({ error: 'StorageUnavailable' }, 503)

/** The module's routes, and the authenticator Wica's other modules use. */
export function authentication(options: AuthOptions): {
  routes: Hono
  authenticator: Authenticator
} {
  const { stores, mode, now } = options
  const pages = { ...defaultPages, ...options.pages }
  const authenticator = createAuthenticator(stores, now, mode.kind === 'single-person')
  const methods = mode.kind === 'sign-in' ? mode.methods : []

  /** The principal of the request, or an answer to send instead. */
  async function principalOf(c: Context): Promise<Principal | Response> {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return failed(c)
    if (found.value === null) return c.json({ error: 'Unauthenticated' }, 401)
    return found.value
  }

  /** A person signed in through the browser, as sensitive changes require. */
  async function browserPerson(c: Context): Promise<(Principal & { kind: 'person' }) | Response> {
    const principal = await principalOf(c)
    if (principal instanceof Response) return principal
    if (principal.kind !== 'person' || !['session', 'local'].includes(principal.credential)) {
      return c.json({ error: 'BrowserSessionRequired' }, 403)
    }
    return principal
  }

  const app = new Hono()

  app.get('/auth/methods', (c) =>
    c.json({
      mode: mode.kind,
      methods: methods.map(({ id, label, flow, emailLinks }) => ({
        id,
        label,
        flow,
        emailLinks: emailLinks === true,
      })),
    }),
  )
  for (const method of methods) {
    // SCIM decides the memberships of the people whose directory it manages (ADR 0030).
    const scimManaged = mode.kind === 'sign-in' && mode.scim?.method === method.id
    const context = signInContext(
      stores,
      now,
      method.id,
      { returnTo: pages.home, failedTo: pages.signIn },
      options.orgs && !scimManaged ? { orgs: options.orgs } : undefined,
      {
        ...(options.orgs ? { orgs: options.orgs } : {}),
        // People SCIM provisions come from the company's directory too.
        directory: method.directory === true || scimManaged,
      },
    )
    app.route(`/auth/methods/${method.id}`, method.routes(context))
  }

  // Linking: the browser's next sign-in with the method adds its identity to this person.
  app.post('/auth/link/:method', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const method = c.req.param('method')
    if (!methods.some((m) => m.id === method)) return c.json({ error: 'UnknownMethod' }, 404)
    c.header('set-cookie', setCookie(c.req.raw, LINK_COOKIE, method, { maxAgeSeconds: 600 }))
    return c.body(null, 204)
  })

  app.get('/auth/session', async (c) => {
    const principal = await principalOf(c)
    if (principal instanceof Response) return principal
    if (principal.kind === 'person' && principal.credential === 'guest')
      return c.json({
        principal: { kind: 'guest', guestId: principal.personId.slice('guest:'.length) },
      })
    const person = await stores.people.get(principal.personId)
    if (!person.ok) return failed(c)
    return c.json({ principal, person: { id: principal.personId, name: person.value?.name ?? '' } })
  })

  app.delete('/auth/session', async (c) => {
    const session = await sessionOf(stores, c.req.raw, now())
    if (!session.ok) return failed(c)
    if (session.value !== null) {
      const closed = await stores.sessions.close(session.value.tokenHash)
      if (!closed.ok) return failed(c)
    }
    c.header('set-cookie', clearSession(c.req.raw))
    return c.body(null, 204)
  })

  app.patch('/auth/person', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown }
    const name = nameOf(body.name)
    if (name === null) return c.json({ error: 'InvalidName' }, 400)
    const renamed = await stores.people.rename(person.personId, name)
    return renamed.ok ? c.body(null, 204) : failed(c)
  })

  app.get('/auth/identities', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const found = await stores.people.identities(person.personId)
    return found.ok ? c.json({ identities: found.value }) : failed(c)
  })

  app.delete('/auth/identities/:provider/:subject', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const identity = { provider: c.req.param('provider'), subject: c.req.param('subject') }
    const removed = await stores.people.unlink(person.personId, identity)
    if (!removed.ok) {
      return removed.failure._tag === 'LastIdentity'
        ? c.json({ error: 'LastIdentity' }, 409)
        : failed(c)
    }
    return removed.value ? c.body(null, 204) : c.json({ error: 'NotFound' }, 404)
  })

  // API keys, for scripts. A key holds the rights it was created with, within its person's.
  app.get('/auth/api-keys', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const keys = await stores.apiKeys.list(person.personId)
    return keys.ok ? c.json({ keys: keys.value }) : failed(c)
  })

  app.post('/auth/api-keys', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; rights?: unknown }
    const name = nameOf(body.name)
    if (name === null) return c.json({ error: 'InvalidName' }, 400)
    const rights =
      Array.isArray(body.rights) && body.rights.every((r) => typeof r === 'string')
        ? (body.rights as string[])
        : [ALL_RIGHTS]
    if (rights.length === 0 || !within(rights, person.rights)) {
      return c.json({ error: 'RightsTooWide' }, 403)
    }
    const token = randomToken(PREFIX.apiKey)
    const key = { id: crypto.randomUUID(), name, rights, createdAt: now() }
    const created = await stores.apiKeys.create({
      ...key,
      personId: person.personId,
      tokenHash: await hashToken(token),
    })
    // The token is shown once: Wica keeps only its hash.
    return created.ok ? c.json({ key, token }, 201) : failed(c)
  })

  app.patch('/auth/api-keys/:id', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const name = nameOf(((await c.req.json().catch(() => ({}))) as { name?: unknown }).name)
    if (name === null) return c.json({ error: 'InvalidName' }, 400)
    const renamed = await stores.apiKeys.rename(person.personId, c.req.param('id'), name)
    if (!renamed.ok) return failed(c)
    return renamed.value ? c.body(null, 204) : c.json({ error: 'NotFound' }, 404)
  })

  app.delete('/auth/api-keys/:id', async (c) => {
    const person = await browserPerson(c)
    if (person instanceof Response) return person
    const revoked = await stores.apiKeys.revoke(person.personId, c.req.param('id'), now())
    if (!revoked.ok) return failed(c)
    return revoked.value ? c.body(null, 204) : c.json({ error: 'NotFound' }, 404)
  })

  // Guests are part of every server (ADR 0016): anyone may take a guest key, which signs in a
  // person created without an account (ADR 0040).
  app.post('/auth/guests', async (c) => {
    const secret = randomToken(PREFIX.guest)
    const id = crypto.randomUUID()
    const at = now()
    const person = await stores.people.create({ id: guestPersonId(id), name: 'Guest', at })
    if (!person.ok) return failed(c)
    const created = await stores.guests.create({ id, secretHash: await hashToken(secret), at })
    return created.ok ? c.json({ id, secret }, 201) : failed(c)
  })

  if (mode.kind === 'single-person') {
    // The command line opens the interface at this address with the launch token, which Wica
    // exchanges for a session cookie, as Jupyter does.
    app.get('/auth/launch', async (c) => {
      const token = c.req.query('token') ?? ''
      if (!(await sameSecret(token, mode.launchToken)))
        return c.json({ error: 'InvalidToken' }, 401)
      const at = now()
      const existing = await stores.people.get(SOLE_PERSON)
      if (!existing.ok) return failed(c)
      if (existing.value === null) {
        const created = await stores.people.create({
          id: SOLE_PERSON,
          name: mode.name ?? 'Me',
          at,
        })
        if (!created.ok) return failed(c)
      }
      // The one person of a local Wica administers it (ADR 0040).
      if (options.orgs) {
        const named = await options.orgs.setInstanceAdmin(SOLE_PERSON, true)
        if (!named.ok) return failed(c)
      }
      const cookie = await openSession(stores, c.req.raw, SOLE_PERSON, at)
      if (!cookie.ok) return failed(c)
      c.header('set-cookie', cookie.value)
      return c.redirect(pages.home, 303)
    })
  }

  app.route(
    '/',
    oauthServerRoutes({
      stores,
      now,
      pages,
      authenticate: browserPerson,
      ...(options.interfaceAddress ? { interfaceAddress: options.interfaceAddress } : {}),
    }),
  )
  if (mode.kind === 'sign-in' && mode.scim)
    app.route('/scim/v2', scimRoutes(stores, now, mode.scim, options.orgs))

  return { routes: app, authenticator }
}
