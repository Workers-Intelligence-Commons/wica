import { type Context, Hono } from 'hono'
import type {
  ApiError,
  ApiErrorTag,
  LinkView,
  TieView,
} from '@workers-intelligence-commons/wica-client/api'
import { API_ERROR_STATUS } from '@workers-intelligence-commons/wica-client/api'
import { fail, ok, type Result } from '../../../result.ts'
import type { SecretRef, Secrets } from '../../../secrets/port.ts'
import { SESSION_TTL_MS } from '../../authenticator.ts'
import { clearCookie, readCookie, setCookie } from '../../cookies.ts'
import {
  type AuthStores,
  type ScimSetting,
  type Identity,
  type SignIn,
  type SignInContext,
  type SsoNote,
  type SsoNotes,
  type Awaited,
  type StorageFailure,
  SUBJECT_CLAIM,
} from '../../port.ts'
import { base64Url, hashToken } from '../../tokens.ts'
import { GIVEN_LINK_MS, makeLink } from '../../links.ts'
import {
  type Flow,
  type Proved,
  ssoProvider,
  type SsoSettings,
  SsoRefusesWica,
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
  /** Who administers this Wica. */
  readonly administrators: () => Promise<Result<readonly string[], { readonly _tag: string }>>
  readonly notes: SsoNotes
  /** Where the interface is, to which its links lead. */
  readonly interfaceAddress: string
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

/** What the browser keeps of a sign-in: also what the person wants when the SSO opens no account. */
type Asked = Flow & {
  /** Makes them a new account, once they were told that they may have one already. */
  readonly create?: true
  /** The token of a link that ties an account to them. */
  readonly tie?: string
}

const flowIn = (cookie: string | undefined): Asked | null => {
  try {
    const flow = JSON.parse(cookie ?? '') as Partial<Asked>
    return flow.state && flow.nonce && flow.verifier ? (flow as Asked) : null
  } catch {
    return null
  }
}

/** What the log says of a failure: its message, since the rest may hold what a token says of someone. */
const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : 'unknown')

const refuse = (c: Context, error: ApiErrorTag) =>
  c.json({ error } satisfies ApiError, API_ERROR_STATUS[error] as 400)

export function ssoSignIn(options: SsoSignInOptions): SignIn {
  const { stores, secrets, now, directory, interfaceAddress } = options
  const { people } = stores
  const issuer = options.settings.url.replace(/\/+$/u, '')
  const provider = ssoProvider(options.settings, { fetch: options.fetch, now })
  const redirectUri = `${new URL(options.wicaUrl).origin}${PATH}/callback`
  const after = (ms: number) => new Date(now().getTime() + ms)

  const none: SsoNote = { issuer, cameIn: null, confirms: null, problem: null }
  /** What is known of this SSO; nothing that was seen of another one. */
  const noted = async (): Promise<SsoNote> => {
    const last = await options.notes.read()
    return last?.issuer === issuer ? last : none
  }
  /** Notes what was seen. It is lost when it cannot be kept, and seen again later. */
  async function note(seen: Partial<SsoNote>): Promise<void> {
    const same = (it: SsoNote) =>
      Object.entries(seen).every(([name, value]) => it[name as keyof SsoNote] === value)
    if (same(await noted())) return
    const kept = await options.notes.write((last) => {
      const before = last?.issuer === issuer ? last : none
      return same(before) ? undefined : { ...before, ...seen }
    })
    if (!kept.ok) console.error('could not note what the SSO did', kept.failure._tag)
  }

  /** Why nobody comes in, and what to do about it, for an administrator. */
  const troubleOf = (cause: unknown): string => {
    const why = reasonOf(cause)
    if (cause instanceof SsoRefusesWica)
      return `The SSO refuses this Wica itself, so nobody can come in through it (${why}). The client identifier or its secret is not the one the SSO has. Whoever runs the server copies both from the page of this client at the SSO into WICA_SSO_CLIENT_ID and WICA_SSO_CLIENT_SECRET, then starts Wica again.`
    if (cause instanceof SsoUnreachable)
      return `This Wica cannot reach the SSO at ${issuer}, so nobody can come in through it (${why}). Look whether it runs, and whether WICA_SSO_URL is the address it gives itself.`
    return `The SSO sent someone back, and this Wica could not believe its answer (${why}). Look at the settings of the client at the SSO: it uses the authorization code flow, and its return address is ${redirectUri}.`
  }

  /** Whether people can come in now; what to do when they cannot. */
  async function trouble(): Promise<string | null> {
    try {
      await provider.ready(redirectUri)
      return null
    } catch (cause) {
      return troubleOf(cause)
    }
  }

  /**
   * The account of whom the SSO proved: the one it already opened, the one its directory made, or
   * the one that confirmed the same address and that this SSO never opened. Anyone else is new, and
   * gets an account by the rule of the administrators (ADR 0036): an SSO may be open to the world.
   * Someone whom the directory seems to know under another identifier gets none: the directory
   * would not take care of it, so it would stay when they leave. While accounts from before are not
   * tied to this SSO, someone new is told so first, unless `create`: one of them may be theirs.
   */
  async function personOf(
    proved: Proved,
    context: SignInContext,
    create: boolean,
  ): Promise<
    Result<
      string,
      | StorageFailure
      | { _tag: 'IdentityTaken' | 'SignUpClosed' | 'NotInDirectory' | 'NoAccountFound' }
    >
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
    if (!create) {
      const before = await stores.wayIn.since(issuer, now())
      if (!before.ok) return before
      const others = await people.unknownTo(issuer, before.value, true)
      if (!others.ok) return others
      if (others.value.length > 0) return fail({ _tag: 'NoAccountFound' })
    }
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

  /**
   * The account of the link `token`, tied from now on to whom the SSO proved. Someone the SSO or its
   * directory already gives another account keeps that one: they would otherwise lose it, and the
   * directory would take care of the wrong one.
   */
  async function tied(
    token: string,
    proved: Proved,
  ): Promise<Result<string, StorageFailure | { _tag: 'LinkEnded' | 'OtherAccount' }>> {
    const hash = await hashToken(token)
    const link = await stores.proofs.read(hash, ['tie'], now())
    if (!link.ok) return link
    const personId = link.value?.personId ?? null
    if (personId === null) return fail({ _tag: 'LinkEnded' })
    const { inDirectory, subject } = proved
    if (directory() !== null && inDirectory !== null) {
      const listed = await stores.scimUsers.byExternalId(inDirectory)
      if (!listed.ok) return listed
      if (listed.value !== null && listed.value.personId !== personId)
        return fail({ _tag: 'OtherAccount' })
    }
    // Whoever came in by themselves since then keeps their account to themselves.
    const known = await people.identities(personId)
    if (!known.ok) return known
    const tie = known.value.find((it) => it.provider === issuer)
    if (tie !== undefined)
      return tie.subject === subject ? ok(personId) : fail({ _tag: 'LinkEnded' })
    const made = await people.tie(personId, { provider: issuer, subject }, { hash, now: now() })
    if (!made.ok)
      return made.failure._tag === 'IdentityTaken'
        ? fail({ _tag: 'OtherAccount' })
        : fail(made.failure)
    return made.value ? ok(personId) : fail({ _tag: 'LinkEnded' })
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

  /**
   * Keeps what the SSO said since `began`: the first address, the access, and what asks again about
   * it. Someone put out after `began` stays out, for what the SSO said before that is old.
   */
  async function welcome(
    personId: string,
    proved: Proved,
    began: Date,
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
      const back = await people.setDeactivated(personId, null, began)
      if (!back.ok) return back
    }
    return ok(undefined)
  }

  /**
   * When an administrator was first seen to have come in through this SSO; `null` while none did.
   * One who is made an administrator later counts from then, and one who came before `since`, when
   * this Wica moved to this SSO again, from now.
   */
  async function cameIn(since: Date): Promise<Result<Date | null, StorageFailure>> {
    const { cameIn: before } = await noted()
    if (before !== null && new Date(before) >= since) return ok(new Date(before))
    const admins = await options.administrators()
    if (!admins.ok) return fail({ _tag: 'StorageUnavailable', cause: admins.failure })
    for (const id of admins.value) {
      const [person, known] = [await people.get(id), await people.identities(id)]
      if (!person.ok) return person
      if (!known.ok) return known
      if (person.value?.deactivatedAt !== null) continue
      if (!known.value.some((it) => it.provider === issuer)) continue
      const at = now()
      await note({ cameIn: at.toISOString() })
      return ok(at)
    }
    return ok(null)
  }

  /**
   * Those who had an account when this SSO took over, and that it never let in: nobody it could say
   * left. Those of a directory count too, since it may never name someone it had before. They have
   * their time from the moment an administrator came in, which shows that people can.
   */
  async function awaited(): Promise<Result<Awaited, StorageFailure>> {
    const since = await stores.wayIn.since(issuer, now())
    if (!since.ok) return since
    const unknown = await people.unknownTo(issuer, since.value, true)
    if (!unknown.ok) return unknown
    const came = await cameIn(since.value)
    if (!came.ok) return came
    const { confirms } = await noted()
    return ok({
      people: unknown.value.filter((person) => person.deactivatedAt === null),
      cut: unknown.value.filter((person) => person.deactivatedAt !== null),
      until: came.value && new Date(came.value.getTime() + FIRST_SIGN_IN_MS),
      byAddress: confirms !== false,
    })
  }

  /** Takes the access of someone, until the SSO lets them in again. */
  async function cut(personId: string): Promise<Result<void, StorageFailure>> {
    const out = await people.setDeactivated(personId, { at: now(), by: 'sso' })
    if (!out.ok) return out
    // They act as no one from here on; what follows only leaves nothing behind.
    return stores.sessions.closeAll(personId)
  }

  /** Cuts those who had all the time they were given to come in, while people can come in. */
  async function cutAwaited(): Promise<Result<void, StorageFailure>> {
    const found = await awaited()
    if (!found.ok) return found
    const { until, people: late } = found.value
    if (until === null || now() < until || late.length === 0) return ok(undefined)
    if ((await trouble()) !== null) return ok(undefined)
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

  /** Where to send the browser to come in, which keeps what `wants` says; `null` when it cannot. */
  const begin = async (c: Context, wants: Pick<Asked, 'create' | 'tie'> = {}) => {
    const flow: Asked = { state: random(), nonce: random(), verifier: random(), ...wants }
    try {
      const to = await provider.start(flow, redirectUri)
      const kept = { maxAgeSeconds: FLOW_SECONDS, path: PATH }
      c.header('set-cookie', setCookie(c.req.raw, COOKIE, JSON.stringify(flow), kept))
      return to
    } catch (cause) {
      console.error('could not start a sign-in through the SSO', reasonOf(cause))
      return null
    }
  }

  /** The link whose token the body holds, which no page of another site can send. */
  const linkIn = async (c: Context) => {
    if (!/^application\/json\b/iu.test(c.req.header('content-type') ?? '')) return null
    const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null
    const token = typeof body?.token === 'string' ? body.token : ''
    const found = await stores.proofs.read(await hashToken(token), ['tie'], now())
    if (!found.ok) return found
    const person = await people.get(found.value?.personId ?? '')
    return person.ok ? ok(person.value && { token, person: person.value }) : person
  }

  return {
    way: 'sso',
    view: () => ({ way: 'sso', name: new URL(issuer).host }),
    awaited,
    ties: true,
    async trouble() {
      const wrong = await trouble()
      if (wrong !== null) return wrong
      const { cameIn: came, problem, confirms } = await noted()
      // Once an administrator came in, what failed for one person is about that person.
      if (came === null && problem !== null) return problem
      return confirms === false
        ? 'The SSO lets people in without saying that it confirmed their address (email_verified), so this Wica cannot find the account they had by it. Have the SSO send that claim as true for the addresses it confirmed, or give people a link under Accounts, which ties their account to the SSO.'
        : null
    },
    linkFor: (personId, { lastsMs = GIVEN_LINK_MS, from } = {}) =>
      makeLink(
        stores.proofs,
        interfaceAddress,
        { kind: 'tie', personId, email: null, lastsMs },
        now(),
        from,
      ),
    sso: { url: issuer, clientId: options.settings.clientId, returnAddress: redirectUri },
    routes(context: SignInContext) {
      const app = new Hono()

      app.use('*', async (c, next) => {
        await next()
        c.header('cache-control', 'no-store')
        c.header('referrer-policy', 'no-referrer')
      })

      app.get('/start', async (c) => {
        const to = await begin(c, c.req.query('new') === undefined ? {} : { create: true })
        return to === null
          ? c.redirect(`${context.pages.signIn}?error=SsoUnreachable`, 303)
          : c.redirect(to, 302)
      })

      // Reading a link leaves it as it is, so that a mail server that opens links uses none up.
      app.post('/link/read', async (c) => {
        const link = await linkIn(c)
        if (link === null) return refuse(c, 'InvalidRequest')
        if (!link.ok) return refuse(c, 'StorageUnavailable')
        if (link.value === null) return refuse(c, 'LinkEnded')
        const { name } = link.value.person
        return c.json({ kind: 'tie', email: null, name } satisfies LinkView)
      })

      app.post('/link', async (c) => {
        const link = await linkIn(c)
        if (link === null) return refuse(c, 'InvalidRequest')
        if (!link.ok) return refuse(c, 'StorageUnavailable')
        if (link.value === null) return refuse(c, 'LinkEnded')
        const to = await begin(c, { tie: link.value.token })
        return to === null ? refuse(c, 'SsoUnreachable') : c.json({ to } satisfies TieView)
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
        const began = now()
        try {
          const claim = directory()?.claim ?? SUBJECT_CLAIM
          proved = await provider.finish(answer, flow, redirectUri, claim)
        } catch (cause) {
          console.error('a sign-in through the SSO failed', reasonOf(cause))
          // What Wica can ask the SSO itself is asked anew each time, so it is not kept.
          if (!(cause instanceof SsoUnreachable || cause instanceof SsoRefusesWica))
            await note({ problem: troubleOf(cause) })
          return refused(cause instanceof SsoUnreachable ? 'SsoUnreachable' : 'ProofRefused')
        }
        await note({
          problem: null,
          ...(proved.email !== null
            ? { confirms: true }
            : (await noted()).confirms === null
              ? { confirms: false }
              : {}),
        })
        const person =
          flow.tie === undefined
            ? await personOf(proved, context, flow.create === true)
            : await tied(flow.tie, proved)
        if (!person.ok)
          return refused(
            person.failure._tag === 'IdentityTaken' ? 'ProofRefused' : person.failure._tag,
          )
        const welcomed = await welcome(person.value, proved, began)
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
