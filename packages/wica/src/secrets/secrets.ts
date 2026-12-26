import { echoless } from './echo.ts'
import { Known } from './known.ts'
import { ownerId } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { aesKey, decodeText, encodeText, randomKey, open, seal } from './envelope.ts'
import { oauth2Refresh } from './oauth2.ts'
import {
  RefreshRefused,
  SecretUseError,
  type MasterKey,
  type MasterKeyUnavailable,
  type Refresher,
  type SealedSecret,
  type SecretInfo,
  type SecretMaterial,
  type SecretRef,
  type Secrets,
  type SecretStore,
  type SecretUnreadable,
  type StoredSecret,
  type UseFailure,
} from './port.ts'

/** How long a turn holds the refresh of a token before another turn may take it over. */
export const REFRESH_LEASE_MS = 30_000
/** How often a turn that waits for another one's refresh looks again. */
const WAIT_MS = 250
/** A request the authenticated fetch sends, with its body read once so it can be sent again. */
type Outgoing = {
  readonly url: string
  readonly method: string
  readonly headers: Headers
  readonly body: ArrayBuffer | null
}

type RequestLike = {
  readonly url: string
  readonly method: string
  readonly headers: Headers
  arrayBuffer(): Promise<ArrayBuffer>
}

const isRequest = (value: unknown): value is RequestLike =>
  typeof value === 'object' &&
  value !== null &&
  'url' in value &&
  'method' in value &&
  'arrayBuffer' in value

/** What `fetch(input, init)` would send, read into plain values. */
async function outgoing(input: unknown, init?: RequestInit): Promise<Outgoing> {
  const base = isRequest(input) ? input : null
  const method = (init?.method ?? base?.method ?? 'GET').toUpperCase()
  const headers = new Headers(init?.headers ?? base?.headers)
  const hasBody = method !== 'GET' && method !== 'HEAD'
  let body: ArrayBuffer | null = null
  if (hasBody && init?.body !== undefined && init.body !== null)
    body = await new Response(init.body).arrayBuffer()
  else if (hasBody && base) body = await base.arrayBuffer()
  return { url: base ? base.url : String(input), method, headers, body }
}

/** The statuses of a redirect, which the authenticated fetch follows itself. */
const REDIRECTS = new Set([301, 302, 303, 307, 308])
/** Redirects one authenticated request follows at most. */
const MAX_REDIRECTS = 10
/** An access token this close to its expiry is refreshed before use. */
const EARLY_MS = 60_000

export type SecretsOptions = {
  readonly store: SecretStore
  readonly masterKey: MasterKey
  readonly now: () => Date
  /** Waits between two looks at a refresh another turn holds. */
  readonly sleep?: (ms: number) => Promise<void>
  /** Calls the token endpoints of `OAuth2Client` refreshers. Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch
}

/** What a call authenticates with, and which version of the secret it came from. */
type InUse = {
  readonly value: string
  readonly version: number
  readonly oauth: boolean
  readonly material: SecretMaterial
}

// Authenticated with the ciphertext, so a ciphertext copied onto another secret does not open.
const context = ({ owner, name }: SecretRef) => JSON.stringify([owner.kind, ownerId(owner), name])

/** The context of a text another module seals, which no secret's own can equal. */
const textContext = (of: string) => `text:${of}`

/** A sealed text as it is kept, or `null` when it is something else. */
function readSealed(text: string): Omit<SealedSecret, 'kind'> | null {
  try {
    const raw: unknown = JSON.parse(text)
    if (!isRecord(raw) || !isTextRecord(raw.dataKey)) return null
    const { masterKeyId, wrapped } = raw.dataKey
    return typeof raw.nonce === 'string' &&
      typeof raw.ciphertext === 'string' &&
      masterKeyId !== undefined &&
      wrapped !== undefined
      ? { nonce: raw.nonce, ciphertext: raw.ciphertext, dataKey: { masterKeyId, wrapped } }
      : null
  } catch {
    return null
  }
}

const serialize = (material: SecretMaterial): string =>
  JSON.stringify(
    material.kind === 'key'
      ? material
      : { ...material, expiresAt: material.expiresAt?.toISOString() ?? null },
  )

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isTextRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((v) => typeof v === 'string')

const deserialize = (text: string): SecretMaterial => {
  const raw = JSON.parse(text) as Record<string, unknown>
  if (raw.kind === 'key' && typeof raw.key === 'string')
    return { kind: 'key', key: raw.key, ...(isTextRecord(raw.env) ? { env: raw.env } : {}) }
  if (raw.kind === 'oauth' && typeof raw.accessToken === 'string') {
    return {
      kind: 'oauth',
      accessToken: raw.accessToken,
      refreshToken: typeof raw.refreshToken === 'string' ? raw.refreshToken : null,
      expiresAt: typeof raw.expiresAt === 'string' ? new Date(raw.expiresAt) : null,
      ...(isRecord(raw.extra) ? { extra: raw.extra } : {}),
    }
  }
  throw new Error('the secret does not hold a known material')
}

const info = (stored: StoredSecret): SecretInfo => ({
  owner: stored.ref.owner,
  name: stored.ref.name,
  kind: stored.kind,
  createdAt: stored.createdAt,
  updatedAt: stored.updatedAt,
})

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The secrets of Wica, over a store and a master key a composition root chose. */
export function createSecrets(options: SecretsOptions): Secrets {
  const { store, masterKey, now } = options
  const sleep = options.sleep ?? defaultSleep
  const tokenFetch = options.fetch ?? globalThis.fetch

  /** Encrypts `text` under a data key of its own, which the master key encrypts. */
  async function sealUnder(
    of: string,
    text: string,
  ): Promise<Result<Omit<SealedSecret, 'kind'>, MasterKeyUnavailable>> {
    const raw = randomKey()
    try {
      const wrapped = await masterKey.wrap(raw)
      if (!wrapped.ok) return wrapped
      return ok({
        ...(await seal(await aesKey(raw), encodeText(text), of)),
        dataKey: wrapped.value,
      })
    } finally {
      raw.fill(0)
    }
  }

  async function sealMaterial(
    ref: SecretRef,
    material: SecretMaterial,
  ): Promise<Result<SealedSecret, MasterKeyUnavailable>> {
    const sealed = await sealUnder(context(ref), serialize(material))
    return sealed.ok ? ok({ kind: material.kind, ...sealed.value }) : sealed
  }

  async function openMaterial(
    stored: StoredSecret,
  ): Promise<Result<SecretMaterial, MasterKeyUnavailable | SecretUnreadable>> {
    const raw = await masterKey.unwrap(stored.dataKey)
    if (!raw.ok) {
      if (raw.failure._tag === 'MasterKeyUnavailable') return fail(raw.failure)
      return fail({ _tag: 'SecretUnreadable', ref: stored.ref, cause: raw.failure })
    }
    try {
      const plain = await open(await aesKey(raw.value), stored, context(stored.ref))
      return ok(deserialize(decodeText(plain)))
    } catch (cause) {
      return fail({ _tag: 'SecretUnreadable', ref: stored.ref, cause })
    } finally {
      raw.value.fill(0)
    }
  }

  const toRefresh = (refresher: Refresher) =>
    typeof refresher === 'function' ? refresher : oauth2Refresh(refresher, tokenFetch, now)

  /**
   * The value to authenticate a call with. An OAuth token that expires soon, or whose `stale`
   * version a provider just refused, is refreshed first, by one turn at a time.
   */
  async function use(
    ref: SecretRef,
    refresher: Refresher | undefined,
    stale?: number,
  ): Promise<Result<InUse, UseFailure>> {
    let waited = 0
    for (;;) {
      const got = await store.get(ref)
      if (!got.ok) return got
      const stored = got.value
      if (stored === null) return fail({ _tag: 'SecretNotFound', ref })
      const opened = await openMaterial(stored)
      if (!opened.ok) return opened
      const material = opened.value
      if (material.kind === 'key') {
        return ok({ value: material.key, version: stored.version, oauth: false, material })
      }
      const at = now()
      const expired =
        stored.version === stale ||
        (material.expiresAt !== null && material.expiresAt.getTime() - EARLY_MS <= at.getTime())
      if (!expired)
        return ok({ value: material.accessToken, version: stored.version, oauth: true, material })
      if (refresher === undefined || material.refreshToken === null) {
        return fail({ _tag: 'RefreshUnavailable', ref })
      }

      const claim = crypto.randomUUID()
      const until = new Date(at.getTime() + REFRESH_LEASE_MS)
      const claimed = await store.claimRefresh(ref, stored.version, claim, at, until)
      if (!claimed.ok) return claimed
      if (!claimed.value) {
        // Another turn refreshes, or a write just changed the secret: look again.
        if (waited >= 2 * REFRESH_LEASE_MS) return fail({ _tag: 'RefreshBusy', ref })
        await sleep(WAIT_MS)
        waited += WAIT_MS
        continue
      }

      let next: SecretMaterial
      try {
        next = await toRefresh(refresher)(material)
      } catch (cause) {
        await store.releaseRefresh(ref, claim)
        return fail({
          _tag: cause instanceof RefreshRefused ? 'RefreshFailed' : 'RefreshNotReached',
          ref,
          cause,
        })
      }
      const sealed = await sealMaterial(ref, next)
      if (!sealed.ok) {
        await store.releaseRefresh(ref, claim)
        return sealed
      }
      const done = await store.completeRefresh(ref, claim, sealed.value, now())
      if (!done.ok) return done
      // The lease ran out and the secret changed meanwhile: the stored tokens win.
      if (done.value === null) continue
      return ok({
        value: next.accessToken,
        version: done.value.version,
        oauth: true,
        material: next,
      })
    }
  }

  return {
    async write(ref, material) {
      const sealed = await sealMaterial(ref, material)
      if (!sealed.ok) return sealed
      const put = await store.put(ref, sealed.value, now())
      return put.ok ? ok(info(put.value)) : put
    },

    async writeFirst(ref, material) {
      const sealed = await sealMaterial(ref, material)
      if (!sealed.ok) return sealed
      const put = await store.putFirst(ref, sealed.value, now())
      return put.ok ? ok(undefined) : put
    },

    remove: (ref) => store.remove(ref),

    async list(owner) {
      const listed = await store.list(owner)
      return listed.ok ? ok(listed.value.map(info)) : listed
    },

    fetch({ ref, origins, header, refresh, fetch: send = globalThis.fetch }) {
      const allowed = new Set(origins.map((origin) => new URL(origin).origin))
      const { name, prefix } = header ?? { name: 'authorization', prefix: 'Bearer ' }
      // Runtimes type `fetch` with their own `Request`; this one passes plain values only.
      const sendPlain = send as unknown as (url: string, init: RequestInit) => Promise<Response>
      const withSecret = (request: Outgoing, secret: string): RequestInit => {
        const headers = new Headers(request.headers)
        headers.set(name, `${prefix}${secret}`)
        return {
          method: request.method,
          headers,
          redirect: 'manual',
          ...(request.body === null ? {} : { body: request.body }),
        }
      }
      // Redirects are followed here, so the secret never goes to an origin outside `origins`.
      const sendFollowing = async (request: Outgoing, secret: string): Promise<Response> => {
        let current = request
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          const response = await sendPlain(current.url, withSecret(current, secret))
          const location = response.headers.get('location')
          if (!REDIRECTS.has(response.status) || location === null)
            return echoless(response, [secret])
          await response.body?.cancel()
          const next = new URL(location, current.url)
          if (!allowed.has(next.origin))
            throw new SecretUseError({ _tag: 'OriginRefused', origin: next.origin })
          const keepsMethod =
            response.status === 307 ||
            response.status === 308 ||
            ['GET', 'HEAD'].includes(current.method)
          current = keepsMethod
            ? { ...current, url: next.href }
            : { url: next.href, method: 'GET', headers: current.headers, body: null }
        }
        throw new SecretUseError({ _tag: 'OriginRefused', origin: new URL(current.url).origin })
      }
      const authenticated = async (input: unknown, init?: RequestInit) => {
        const request = await outgoing(input, init)
        const origin = new URL(request.url).origin
        if (!allowed.has(origin)) throw new SecretUseError({ _tag: 'OriginRefused', origin })
        const first = await use(ref, refresh)
        if (!first.ok) throw new SecretUseError(first.failure)
        const response = await sendFollowing(request, first.value.value)
        if (response.status !== 401 || !first.value.oauth || refresh === undefined) return response
        const second = await use(ref, refresh, first.value.version)
        if (!second.ok) throw new SecretUseError(second.failure)
        await response.body?.cancel()
        return sendFollowing(request, second.value.value)
      }
      return authenticated as typeof fetch
    },

    credential(owner, { name, refresh }) {
      return async (provider) => {
        const used = await use({ owner, name: name(provider) }, refresh?.(provider))
        if (!used.ok) throw new SecretUseError(used.failure)
        return used.value.value
      }
    },

    async material(ref, refresh) {
      const used = await use(ref, refresh)
      return used.ok ? ok(used.value.material) : used
    },

    async known(owners) {
      const values: string[] = []
      for (const owner of owners) {
        const listed = await store.list(owner)
        if (!listed.ok) return listed
        for (const stored of listed.value) {
          const opened = await openMaterial(stored)
          if (!opened.ok) {
            if (opened.failure._tag === 'MasterKeyUnavailable') return fail(opened.failure)
            continue
          }
          const material = opened.value
          if (material.kind === 'key') values.push(material.key)
          else
            values.push(
              material.accessToken,
              ...(material.refreshToken ? [material.refreshToken] : []),
            )
        }
      }
      return ok(Known.of(values))
    },

    async seal(of, text) {
      const sealed = await sealUnder(textContext(of), text)
      return sealed.ok ? ok(JSON.stringify(sealed.value)) : sealed
    },
    async open(of, sealed) {
      const read = readSealed(sealed)
      if (read === null) return fail({ _tag: 'SealBroken', cause: 'it is no sealed text' })
      const raw = await masterKey.unwrap(read.dataKey)
      if (!raw.ok)
        return raw.failure._tag === 'MasterKeyUnavailable'
          ? fail(raw.failure)
          : fail({ _tag: 'SealBroken', cause: raw.failure })
      try {
        return ok(decodeText(await open(await aesKey(raw.value), read, textContext(of))))
      } catch (cause) {
        return fail({ _tag: 'SealBroken', cause })
      } finally {
        raw.value.fill(0)
      }
    },

    async rewrapDataKeys() {
      const current = await masterKey.currentId()
      if (!current.ok) return current
      const pending = await store.wrappedByOthers(current.value)
      if (!pending.ok) return pending
      let rewrapped = 0
      const unreadable: SecretRef[] = []
      for (const stored of pending.value) {
        const raw = await masterKey.unwrap(stored.dataKey)
        if (!raw.ok) {
          if (raw.failure._tag === 'MasterKeyUnavailable') return fail(raw.failure)
          unreadable.push(stored.ref)
          continue
        }
        const wrapped = await masterKey.wrap(raw.value)
        raw.value.fill(0)
        if (!wrapped.ok) return wrapped
        // `false` when a write replaced the secret meanwhile, already under the current key.
        const replaced = await store.rewrap(stored.ref, stored.version, wrapped.value)
        if (!replaced.ok) return replaced
        if (replaced.value) rewrapped += 1
      }
      return ok({ rewrapped, unreadable })
    },
  }
}
