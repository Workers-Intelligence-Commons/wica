import { Hono } from 'hono'
import { fail, ok, type Result } from '../../../result.ts'
import type { SecretRef, Secrets } from '../../../secrets/port.ts'
import { SESSION_TTL_MS } from '../../authenticator.ts'
import { clearCookie, readCookie, setCookie } from '../../cookies.ts'
import {
  type AuthStores,
  type Person,
  type ScimSetting,
  type Identity,
  type SignIn,
  type SignInContext,
  type StorageFailure,
  SUBJECT_CLAIM,
} from '../../port.ts'
import { base64Url } from '../../tokens.ts'
import {
  type Flow,
  type Proved,
  ssoProvider,
  type SsoSettings,
  SsoUnclear,
  SsoUnreachable,
} from './provider.ts'

// People come in through one OpenID Connect provider, which decides who has access (ADR 0081). It
// is asked again regularly, with a token it gave for that: a no puts the person out with their
// Wicamarades, and no answer changes nothing.

export type SsoSignInOptions = {
  readonly settings: SsoSettings
  readonly stores: AuthStores
  /** Keeps the token that asks again about each person. */
  readonly secrets: Pick<Secrets, 'write' | 'remove' | 'material'>
  readonly now: () => Date
  /** Where Wica is, to which the SSO sends the browser back. */
  readonly wicaUrl: string
  /** Reaches the SSO, which whoever hosts Wica chose, wherever it is. */
  readonly fetch: typeof fetch
  /** What an administrator set of the directory of the SSO; `null` when Wica takes none. */
  readonly directory: () => ScimSetting | null
}

const COOKIE = 'wica_sso'
const PATH = '/auth/sso'
const FLOW_SECONDS = 600
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** A little under an hour, so that a server that looks each hour finds everyone of the last one. */
const ASK_EVERY_MS = 55 * MINUTE
/** After no answer. */
const ASK_LATER_MS = 5 * MINUTE
/** With an SSO that gives nothing to ask again with: the session, then the access without one. */
const UNASKED_SESSION_MS = DAY
const UNASKED_ACCESS_MS = 30 * DAY
/**
 * How long people who had an account when an SSO took over keep what is open without coming in
 * through it: nothing has asked the SSO about them, so someone who left would stay for ever.
 */
const FIRST_SIGN_IN_MS = 14 * DAY
/** How long one round of questions lasts, and how many in a row go unanswered before it stops. */
const ROUND_MS = 4 * MINUTE
const UNANSWERED = 3
const BATCH = 50
/** How many others are asked about when a refusal may not be about the person. */
const OTHERS = 3

/** The secret that asks the SSO about a person. */
export const ssoSecret = (personId: string): SecretRef => ({
  owner: { kind: 'person', personId },
  name: 'sso',
})

const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)))

const flowIn = (cookie: string | undefined): Flow | null => {
  try {
    const flow = JSON.parse(cookie ?? '') as Partial<Flow>
    return flow.state && flow.nonce && flow.verifier ? (flow as Flow) : null
  } catch {
    return null
  }
}

/** What the log says of a failure: its message, since the rest may hold what a token says of someone. */
const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : 'unknown')

export function ssoSignIn(options: SsoSignInOptions): SignIn {
  const { stores, secrets, now, directory } = options
  const { people } = stores
  const issuer = options.settings.url.replace(/\/+$/u, '')
  const provider = ssoProvider(options.settings, { fetch: options.fetch, now })
  const redirectUri = `${new URL(options.wicaUrl).origin}${PATH}/callback`
  const after = (ms: number) => new Date(now().getTime() + ms)

  /**
   * The account of whom the SSO proved: the one it already opened, the one its directory made, or
   * the one that confirmed the same address and that this SSO never opened. Anyone else is new, and
   * gets an account by the rule of the administrators (ADR 0036): an SSO may be open to the world.
   * Someone whom the directory seems to know under another identifier gets none: the directory
   * would not take care of it, so it would stay when they leave.
   */
  async function personOf(
    proved: Proved,
    context: SignInContext,
  ): Promise<
    Result<string, StorageFailure | { _tag: 'IdentityTaken' | 'SignUpClosed' | 'NotInDirectory' }>
  > {
    const identity: Identity = { provider: issuer, subject: proved.subject }
    const owner = await people.owner(identity)
    if (!owner.ok) return owner
    if (owner.value !== null) return ok(owner.value)
    const setting = directory()
    const { inDirectory } = proved
    const listed =
      inDirectory === null ? ok(null) : await stores.scimUsers.byExternalId(inDirectory)
    if (!listed.ok) return listed
    const sameEmail = proved.email === null ? ok(null) : await people.byEmail(proved.email)
    if (!sameEmail.ok) return sameEmail
    for (const personId of [listed.value?.personId ?? null, sameEmail.value]) {
      if (personId === null) continue
      const linked = await people.link(personId, identity, now())
      if (linked.ok) return ok(personId)
      if (linked.failure._tag !== 'IdentityTaken') return linked
      // This SSO opens that account for another subject: the address went to someone else.
    }
    if (setting !== null) {
      const claim = setting.claim ?? SUBJECT_CLAIM
      const seems = listed.value !== null ? ok(true) : await seemsListed(proved)
      if (!seems.ok) return seems
      if (seems.value) {
        console.error(
          listed.value === null
            ? `someone came in through the SSO whom the directory seems to know, and the claim ${claim} does not give the identifier the directory gives them (externalId). An administrator sets the claim in the settings of this Wica. The SSO gave these claims: ${proved.claims.join(', ')}`
            : `two people came in through the SSO with the same claim ${claim}, which has to name one person`,
        )
        return fail({ _tag: 'NotInDirectory' })
      }
    }
    const admitted = await context.admits(proved.email ?? '')
    if (!admitted.ok) return admitted
    // The same answer as above: it does not say whether the directory knows an address.
    if (!admitted.value) return fail({ _tag: setting === null ? 'SignUpClosed' : 'NotInDirectory' })
    const id = crypto.randomUUID()
    const created = await people.createWithIdentity(
      {
        id,
        name: (proved.name ?? 'Someone').slice(0, 100),
        email: sameEmail.value === null ? proved.email : null,
        at: now(),
      },
      identity,
    )
    if (created.ok) {
      const arrived = proved.email === null ? ok(undefined) : await context.arrived(proved.email)
      return arrived.ok ? ok(id) : arrived
    }
    return created.failure._tag === 'StorageUnavailable'
      ? fail(created.failure)
      : fail({ _tag: 'IdentityTaken' })
  }

  /** Whether the directory has someone under a name the SSO gives this person unconfirmed. */
  async function seemsListed(proved: Proved): Promise<Result<boolean, StorageFailure>> {
    for (const name of proved.unconfirmed) {
      const named = await stores.scimUsers.list(name)
      if (!named.ok) return named
      if (named.value.length > 0) return ok(true)
      const owner = await people.byEmail(name.toLowerCase())
      if (!owner.ok) return owner
      if (owner.value === null) continue
      const listed = await stores.scimUsers.get(owner.value)
      if (!listed.ok) return listed
      if (listed.value !== null) return ok(true)
    }
    return ok(false)
  }

  /** Keeps what the SSO said: the first address, the access, and what asks again about it. */
  async function welcome(
    personId: string,
    proved: Proved,
  ): Promise<Result<void, { _tag: string }>> {
    const person = await people.get(personId)
    if (!person.ok) return person
    if (person.value?.email === null && proved.email !== null) {
      const set = await people.setEmail(personId, proved.email)
      if (!set.ok && set.failure._tag !== 'EmailTaken') return set
    }
    const ref = ssoSecret(personId)
    const kept = proved.tokens ? await secrets.write(ref, proved.tokens) : await secrets.remove(ref)
    if (!kept.ok) return kept
    const planned = await people.askAgain(
      { provider: issuer, subject: proved.subject },
      after(proved.tokens ? ASK_EVERY_MS : UNASKED_ACCESS_MS),
    )
    if (!planned.ok) return planned
    // What the SSO took away it gives back; what a directory took away, only the directory does.
    if (person.value?.deactivatedBy === 'sso') {
      const back = await people.setDeactivated(personId, null)
      if (!back.ok) return back
    }
    return ok(undefined)
  }

  /**
   * Those who had an account when this SSO took over, and that it never let in: nobody it could say
   * left. Whom a directory takes care of leaves with it.
   */
  async function awaited(): Promise<
    Result<{ readonly people: readonly Person[]; readonly until: Date }, StorageFailure>
  > {
    const since = await stores.wayIn.since(issuer, now())
    if (!since.ok) return since
    const unknown = await people.unknownTo(issuer, since.value)
    if (!unknown.ok) return unknown
    const listed = directory() === null ? ok([]) : await stores.scimUsers.list()
    if (!listed.ok) return listed
    const cared = new Set(listed.value.map((it) => it.personId))
    return ok({
      people: unknown.value.filter((person) => !cared.has(person.id)),
      until: new Date(since.value.getTime() + FIRST_SIGN_IN_MS),
    })
  }

  /** Takes the access of someone, until the SSO lets them in again. */
  async function cut(personId: string): Promise<Result<void, StorageFailure>> {
    const out = await people.setDeactivated(personId, { at: now(), by: 'sso' })
    if (!out.ok) return out
    // They act as no one from here on; what follows only leaves nothing behind.
    return stores.sessions.closeAll(personId)
  }

  /** Cuts those who had all the time they were given to come in through the SSO, once it answers. */
  async function cutAwaited(): Promise<Result<void, StorageFailure>> {
    const found = await awaited()
    if (!found.ok) return found
    const { until, people: late } = found.value
    if (now() < until || late.length === 0) return ok(undefined)
    // While it does not answer, nobody could come in.
    if (!(await provider.answers())) return ok(undefined)
    for (const person of late) {
      const out = await cut(person.id)
      if (!out.ok) return out
    }
    return ok(undefined)
  }

  type Known = Identity & { readonly personId: string }

  /** What the SSO says of a person now: `unclear` for a refusal that may not be about them. */
  async function asked(identity: Known): Promise<'yes' | 'no' | 'unclear' | 'silent'> {
    let unclear = false
    const ask = () =>
      secrets.material(ssoSecret(identity.personId), async (current) => {
        try {
          return await provider.again(current, identity.subject)
        } catch (cause) {
          unclear = cause instanceof SsoUnclear
          throw cause
        }
      })
    let said = await ask()
    // They may have come in again while the former token was refused: the new one is asked too.
    if (!said.ok && said.failure._tag === 'RefreshFailed') said = await ask()
    if (said.ok) return 'yes'
    if (unclear) return 'unclear'
    return said.failure._tag === 'RefreshFailed' || said.failure._tag === 'SecretNotFound'
      ? 'no'
      : 'silent'
  }

  /** Whether the SSO says yes of someone else now, so that what it refuses is not Wica. */
  async function answersForOthers(identity: Known): Promise<boolean> {
    // Those it said yes of within the hour, the last ones first.
    const known = await people.toAsk(issuer, after(ASK_EVERY_MS), BATCH)
    if (!known.ok) return false
    const others = known.value.filter((it) => it.personId !== identity.personId)
    for (const other of others.toReversed().slice(0, OTHERS))
      if ((await asked(other)) === 'yes')
        return (await people.askAgain(other, after(ASK_EVERY_MS))).ok
    return false
  }

  /** Whether a person has access now; `null` when the SSO does not say. */
  async function hasAccess(identity: Known): Promise<boolean | null> {
    const said = await asked(identity)
    if (said === 'unclear' && (await answersForOthers(identity))) return false
    if (said === 'unclear')
      console.error(
        'the SSO refuses to say whether a person still has access, and says it of nobody',
      )
    return said === 'yes' ? true : said === 'no' ? false : null
  }

  return {
    way: 'sso',
    view: () => ({ way: 'sso', name: new URL(issuer).host }),
    awaited,
    sso: { url: issuer, clientId: options.settings.clientId, returnAddress: redirectUri },
    routes(context: SignInContext) {
      const app = new Hono()

      app.use('*', async (c, next) => {
        await next()
        c.header('cache-control', 'no-store')
        c.header('referrer-policy', 'no-referrer')
      })

      app.get('/start', async (c) => {
        const flow: Flow = { state: random(), nonce: random(), verifier: random() }
        try {
          const to = await provider.start(flow, redirectUri)
          c.header(
            'set-cookie',
            setCookie(c.req.raw, COOKIE, JSON.stringify(flow), {
              maxAgeSeconds: FLOW_SECONDS,
              path: PATH,
            }),
          )
          return c.redirect(to, 302)
        } catch (cause) {
          console.error('could not start a sign-in through the SSO', reasonOf(cause))
          return c.redirect(`${context.pages.signIn}?error=SsoUnreachable`, 303)
        }
      })

      app.get('/callback', async (c) => {
        const cleared = clearCookie(c.req.raw, COOKIE, PATH)
        const refused = (tag: string) => {
          c.header('set-cookie', cleared)
          return c.redirect(`${context.pages.signIn}?error=${tag}`, 303)
        }
        const answer = new URL(c.req.url).searchParams
        const flow = flowIn(readCookie(c.req.raw, COOKIE))
        if (flow === null) return refused('FlowExpired')
        if (answer.get('state') !== flow.state) return refused('ProofRefused')
        if (answer.get('error') === 'access_denied') return refused('AccessDenied')
        let proved: Proved
        try {
          const claim = directory()?.claim ?? SUBJECT_CLAIM
          proved = await provider.finish(answer, flow, redirectUri, claim)
        } catch (cause) {
          console.error('a sign-in through the SSO failed', reasonOf(cause))
          return refused(cause instanceof SsoUnreachable ? 'SsoUnreachable' : 'ProofRefused')
        }
        const person = await personOf(proved, context)
        if (!person.ok)
          return refused(
            person.failure._tag === 'IdentityTaken' ? 'ProofRefused' : person.failure._tag,
          )
        const welcomed = await welcome(person.value, proved)
        if (!welcomed.ok) return refused('StorageUnavailable')
        const entered = await context.enter(c.req.raw, person.value, {
          lastsMs: proved.tokens ? SESSION_TTL_MS : UNASKED_SESSION_MS,
        })
        if (!entered.ok) return refused(entered.failure._tag)
        c.header('set-cookie', cleared)
        c.header('set-cookie', entered.value, { append: true })
        return c.redirect(context.pages.home, 303)
      })

      return app
    },

    async tend() {
      const ends = now().getTime() + ROUND_MS
      let unanswered = 0
      const late = await cutAwaited()
      if (!late.ok) return late
      while (now().getTime() < ends) {
        const due = await people.toAsk(issuer, now(), BATCH)
        if (!due.ok) return due
        if (due.value.length === 0) return ok(undefined)
        for (const identity of due.value) {
          const access = await hasAccess(identity)
          if (access === false) {
            const out = await cut(identity.personId)
            if (!out.ok) return out
            const removed = await secrets.remove(ssoSecret(identity.personId))
            if (!removed.ok) return removed
            continue
          }
          const next = await people.askAgain(identity, after(access ? ASK_EVERY_MS : ASK_LATER_MS))
          if (!next.ok) return next
          unanswered = access === null ? unanswered + 1 : 0
          if (unanswered >= UNANSWERED) return ok(undefined)
        }
      }
      return ok(undefined)
    },
  }
}
