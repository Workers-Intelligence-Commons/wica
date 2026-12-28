import { fail, ok, type Result } from '../result.ts'
import { clearCookie, readCookie, SESSION_COOKIE, setCookie } from './cookies.ts'
import {
  ALL_RIGHTS,
  type Authenticator,
  type AuthStores,
  type Basis,
  type Credential,
  type Principal,
  type Session,
  type StorageFailure,
} from './port.ts'
import { bearer, hashToken, PREFIX, randomToken } from './tokens.ts'

/** How long a browser session lasts. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000

/** Header of a guest's key: its identifier, a dot, its secret. */
export const GUEST_HEADER = 'x-wica-guest'

/**
 * The person id of the guest of key `guestId`: a person created without an account (ADR 0040),
 * whose conversations their account takes once they create it.
 */
export const guestPersonId = (guestId: string): string => `guest:${guestId}`

export type Clock = () => Date

/** The browser session of `request`, when its cookie names one that is open. */
export async function sessionOf(
  stores: AuthStores,
  request: Request,
  now: Date,
): Promise<Result<(Session & { readonly tokenHash: string }) | null, StorageFailure>> {
  const token = readCookie(request, SESSION_COOKIE)
  if (token === undefined) return ok(null)
  const tokenHash = await hashToken(token)
  const found = await stores.sessions.find(tokenHash, now)
  if (!found.ok || found.value === null) return found as Result<null, StorageFailure>
  return ok({ ...found.value, tokenHash })
}

type OpenedWith = {
  readonly lastsMs?: number
  readonly passkeyId?: string | null
  readonly from?: Basis | null
}

/** Opens a session for the person, while what they came in with holds, and returns its cookie. */
export async function openSession(
  stores: AuthStores,
  request: Request,
  personId: string,
  now: Date,
  { lastsMs = SESSION_TTL_MS, passkeyId = null, from = null }: OpenedWith = {},
): Promise<Result<string, StorageFailure | { readonly _tag: 'ProofEnded' }>> {
  const token = randomToken(PREFIX.session)
  const opened = await stores.sessions.open(
    {
      tokenHash: await hashToken(token),
      personId,
      signedInAt: now,
      expiresAt: new Date(now.getTime() + lastsMs),
      passkeyId,
    },
    from,
  )
  if (!opened.ok) return opened
  if (!opened.value) return fail({ _tag: 'ProofEnded' })
  return ok(setCookie(request, SESSION_COOKIE, token, { maxAgeSeconds: lastsMs / 1000 }))
}

export const clearSession = (request: Request): string => clearCookie(request, SESSION_COOKIE)

/**
 * Tells who a request acts as: its bearer token (API key or OAuth access token), else its session
 * cookie, else its guest key. A request whose bearer token is not valid acts as no one, so a
 * script's revoked key never falls back on a browser's cookie. A deactivated person acts as no one.
 */
export function createAuthenticator(stores: AuthStores, now: Clock, local: boolean): Authenticator {
  async function person(
    personId: string,
    credential: Credential,
    rights: readonly string[],
    known: Pick<Extract<Principal, { kind: 'person' }>, 'signedInAt' | 'session' | 'program'> = {},
  ): Promise<Result<Principal | null, StorageFailure>> {
    const found = await stores.people.get(personId)
    if (!found.ok) return found
    if (found.value === null || found.value.deactivatedAt !== null) return ok(null)
    return ok({
      kind: 'person',
      personId,
      credential,
      rights,
      ...known,
    })
  }

  return {
    async authenticate(request) {
      const at = now()
      const token = bearer(request)
      if (token !== undefined) {
        const hash = await hashToken(token)
        if (token.startsWith(`${PREFIX.apiKey}_`)) {
          const key = await stores.apiKeys.find(hash, at)
          if (!key.ok) return key
          return key.value
            ? person(key.value.personId, 'api-key', key.value.rights, {
                program: `key:${key.value.id}`,
              })
            : ok(null)
        }
        if (token.startsWith(`${PREFIX.accessToken}_`)) {
          const grant = await stores.oauth.access(hash, at)
          if (!grant.ok) return grant
          return grant.value
            ? person(grant.value.personId, 'oauth', grant.value.rights, {
                program: `client:${grant.value.clientId}`,
              })
            : ok(null)
        }
        return ok(null)
      }
      const session = await sessionOf(stores, request, at)
      if (!session.ok) return session
      if (session.value !== null) {
        const { personId, signedInAt, tokenHash } = session.value
        const found = await person(personId, local ? 'local' : 'session', [ALL_RIGHTS], {
          signedInAt,
          session: tokenHash,
        })
        if (!found.ok || found.value !== null) return found
      }
      // A guest is a person created without an account (ADR 0040), signed in by its guest key.
      const [id, secret] = (request.headers.get(GUEST_HEADER) ?? '').split('.')
      if (!id || !secret) return ok(null)
      const verified = await stores.guests.verify(id, await hashToken(secret))
      if (!verified.ok) return fail(verified.failure)
      return verified.value ? person(guestPersonId(id), 'guest', [ALL_RIGHTS]) : ok(null)
    },
  }
}
