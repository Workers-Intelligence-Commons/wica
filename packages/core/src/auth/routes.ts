import type { WayInView } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import {
  type Clock,
  clearSession,
  createAuthenticator,
  guestCookie,
  openSession,
  sessionOf,
} from './authenticator.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import type { ServiceEntry } from '../services/port.ts'
import { commandLineToken, oauthServerRoutes } from './oauth-server.ts'
import { type AuthPages, defaultPages } from './pages.ts'
import {
  type Authenticator,
  GUEST_PROVIDER,
  type AuthStores,
  type Guests,
  type Principal,
  type SignIn,
} from './port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { scimRoutes } from './scim.ts'
import type { ScimSetting } from './port.ts'
import { signInContext } from './sign-in.ts'
import { placeOf } from './place.ts'
import { hashToken, PREFIX, randomToken, sameSecret } from './tokens.ts'

/**
 * How people prove who they are. A single-person instance (ADR 0003) has one person and no sign-in:
 * the command line opens it with a launch token. Any other server lets people in the one way whoever
 * hosts it chose (ADR 0081). API keys and the OAuth server exist in both.
 */
export type AuthMode =
  | { readonly kind: 'single-person'; readonly launchToken: string; readonly name?: string }
  | { readonly kind: 'sign-in'; readonly signIn: SignIn }

export type AuthOptions = {
  readonly stores: AuthStores
  /** Where SCIM keeps the directory's groups and the roles they give; absent, SCIM has no groups. */
  readonly orgs?: OrgStore
  readonly mode: AuthMode
  /**
   * What the administrators set about the directory of an SSO, read at each request; absent, or
   * where Wica signs people in itself, Wica takes none.
   */
  readonly scim?: () => ScimSetting | null
  /** The network address a request came from, as the platform knows it. */
  readonly clientAddress?: (request: Request) => string | undefined
  readonly now: Clock
  /**
   * Gives an account what the guest of the same browser had by links, as someone signs in to it: a
   * new account is the same person already (ADR 0083).
   */
  readonly guestCame?: (
    guest: string,
    personId: string,
  ) => Promise<Result<void, { readonly _tag: string; readonly cause: unknown }>>
  readonly pages?: Partial<AuthPages>
  /** The interface's public address, when it is not at the root of Wica's origin (ADR 0041). */
  readonly interfaceAddress?: string
}

/** The single person's identifier on a single-person instance. */
export const SOLE_PERSON = 'local'

const failed = (c: Context) => c.json({ error: 'StorageUnavailable' }, 503)

/** The module's routes, and the authenticator Wica's other modules use. */
export function authentication(options: AuthOptions): {
  routes: Hono
  authenticator: Authenticator
  guests: Guests
} {
  const { stores, mode, now } = options
  const pages = { ...defaultPages, ...options.pages }
  const authenticator = createAuthenticator(stores, now, mode.kind === 'single-person')
  const signIn = mode.kind === 'sign-in' ? mode.signIn : null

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

  app.get('/auth/way', (c) =>
    c.json(
      (signIn === null
        ? { mode: 'single-person' }
        : { mode: 'sign-in', ...signIn.view() }) satisfies WayInView,
    ),
  )
  if (signIn !== null)
    app.route(
      `/auth/${signIn.way}`,
      signIn.routes(
        signInContext(stores, now, { home: pages.home, signIn: pages.signIn }, options),
      ),
    )

  app.get('/auth/session', async (c) => {
    const principal = await principalOf(c)
    if (principal instanceof Response) return principal
    if (principal.kind === 'person' && principal.credential === 'guest')
      return c.json({
        principal: { kind: 'guest', personId: principal.personId },
      })
    const person = await stores.people.get(principal.personId)
    if (!person.ok) return failed(c)
    // Which program it is serves the calls it makes (ADR 0056), and it knows itself already. Which
    // session it is serves Wica alone.
    const {
      program: _,
      session: __,
      ...shown
    } = {
      program: undefined,
      session: undefined,
      ...principal,
    }
    return c.json({
      principal: shown,
      person: { id: principal.personId, name: person.value?.name ?? '' },
    })
  })

  app.delete('/auth/session', async (c) => {
    const session = await sessionOf(stores, c.req.raw, now())
    if (!session.ok) return failed(c)
    // A sign-out made without a network names the session it is owed for: someone may have signed
    // in here since, and stays (ADR 0105).
    const { person, signedInAt } = c.req.query()
    if (
      session.value !== null &&
      person !== undefined &&
      (session.value.personId !== person || session.value.signedInAt.toISOString() !== signedInAt)
    )
      return c.body(null, 204)
    if (session.value !== null) {
      const closed = await stores.sessions.close(session.value.tokenHash)
      if (!closed.ok) return failed(c)
    }
    c.header('set-cookie', clearSession(c.req.raw))
    return c.body(null, 204)
  })

  if (mode.kind === 'single-person') {
    // The command line opens the interface at this address with the launch token, which Wica
    // exchanges for a session cookie, as Jupyter does.
    const launched = async (c: Context, token: string, at: Date): Promise<Response | null> => {
      if (!(await sameSecret(token, mode.launchToken)))
        return c.json({ error: 'InvalidToken' }, 401)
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
      return null
    }
    app.get('/auth/launch', async (c) => {
      const at = now()
      const refused = await launched(c, c.req.query('token') ?? '', at)
      if (refused) return refused
      const cookie = await openSession(stores, c.req.raw, SOLE_PERSON, at)
      if (!cookie.ok) return failed(c)
      c.header('set-cookie', cookie.value)
      return c.redirect(pages.home, 303)
    })
    // `wica acp` joins an editor to it with the same token, and acts as the command line does on
    // any server (ADR 0056).
    app.post('/auth/launch', async (c) => {
      const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null
      const at = now()
      const refused = await launched(c, typeof body?.token === 'string' ? body.token : '', at)
      if (refused) return refused
      const access = await commandLineToken(stores, SOLE_PERSON, at)
      c.header('cache-control', 'no-store')
      return access.ok ? c.json({ access_token: access.value }) : failed(c)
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
  if (signIn?.way === 'sso' && options.scim)
    app.route('/scim/v2', scimRoutes(stores, now, options.scim, options.orgs))

  const guests: Guests = {
    placeOf: (request) => placeOf(options.clientAddress?.(request)),
    async make(request) {
      const secret = randomToken(PREFIX.guest)
      const [id, personId] = [crypto.randomUUID(), crypto.randomUUID()]
      const at = now()
      const person = await stores.people.createWithIdentity(
        { id: personId, name: 'Guest', at },
        { provider: GUEST_PROVIDER, subject: id },
      )
      if (!person.ok) return fail({ _tag: 'StorageUnavailable', cause: person.failure })
      const secretHash = await hashToken(secret)
      const kept = await stores.guests.create({ id, personId, secretHash, at })
      if (!kept.ok) {
        await stores.people.erase(personId)
        return kept
      }
      return ok({ personId, cookie: guestCookie(request, { id, secret }) })
    },
  }
  return { routes: app, authenticator, guests }
}

/** What a signed-in person sets about how they come in, which the services do (ADR 0056). */
export function identityRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
  /** Whether Wica itself lets people in: with an SSO, they have nothing to set here. */
  readonly own: boolean
}): Hono<AuthorizedEnv> {
  const { serve } = options.entry
  const app = new Hono<AuthorizedEnv>()
  const asPerson = authenticated(options.authenticator)
  app.patch('/person', asPerson, serve('rename_person'))
  if (options.own) {
    app.get('/ways', asPerson, serve('list_ways_in'))
    app.get('/ways/others', asPerson, serve('list_other_access'))
    app.delete('/ways/others', asPerson, serve('disconnect_everything_else'))
    app.delete('/ways/passkeys/:passkey', asPerson, serve('remove_passkey'))
    app.delete('/ways/password', asPerson, serve('remove_password'))
  }
  app.get('/api-keys', asPerson, serve('list_api_keys'))
  app.post('/api-keys', asPerson, serve('create_api_key', 201))
  app.patch('/api-keys/:key', asPerson, serve('rename_api_key'))
  app.delete('/api-keys/:key', asPerson, serve('revoke_api_key'))
  return app
}
