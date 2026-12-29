import { type Context, Hono } from 'hono'
import { languageAsked, reasonIn, sayIn } from '../../../texts/texts.ts'
import type {
  ApiError,
  ApiErrorTag,
  LinkAskedView,
  LinkView,
  PasskeyView,
} from '@workers-intelligence-commons/wica-client/api'
import { API_ERROR_STATUS } from '@workers-intelligence-commons/wica-client/api'
import { type Email, type EmailSender, isOneAddress } from '../../../email/port.ts'
import { fail, ok, type Result } from '../../../result.ts'
import { EMAILED_LINK_MS, GIVEN_LINK_MS, makeLink, type MadeLink } from '../../links.ts'
import {
  type AuthStores,
  type Basis,
  type PasswordHasher,
  type Person,
  type SignIn,
  type SignInContext,
  type SignInFailure,
  type StoredPassword,
  type StorageFailure,
  OWN_PROVIDER,
} from '../../port.ts'
import type { Blind } from '../../blind.ts'
import { readCookie, setCookie } from '../../cookies.ts'
import { hashToken, randomToken, sameSecret } from '../../tokens.ts'
import { passkeyCeremonies, passkeyPlace } from './passkeys.ts'
import { isLong, passwordProblem } from './password-rules.ts'
import {
  type Changed,
  changedEmail,
  confirmEmail,
  enterEmail,
  noAccountEmail,
  takenEmail,
  unconfirmedEmail,
} from './texts.ts'
import { fewAtOnce } from './leaving.ts'
import { boundedChecks, knownPlace, NOWHERE, TooBusy } from './checks.ts'
import {
  ANYONE,
  confirmTurns,
  type Counted,
  deviceTurns,
  LINKS_ASKED,
  linkTurns,
  ownTurns,
  passwordTurns,
  type Source,
  TURNED_AWAY,
  TURNED_AWAY_MS,
  turns,
} from './turns.ts'

// Wica signs people in itself (ADR 0081): a passkey, a password, or a link sent by email. While it
// sends emails, a link is how anyone comes in for the first time or without their device, and it
// confirms their address at once. While it sends none, people make their account with a password,
// and the address they type proves nothing. What Wica answers never says whether an address has an
// account: the answer, and the work behind it, are the same for each.

export type WicaSignInOptions = {
  readonly stores: AuthStores
  readonly now: () => Date
  /** Where the interface is: its links lead there, and passkeys belong to its name. */
  readonly interfaceAddress: string
  /** How emails leave now; `null` while an administrator set nothing. */
  readonly email: () => EmailSender | null
  readonly passwords: PasswordHasher
  /** Names what is counted, without saying what it is. */
  readonly blind: Blind
}

/** How long after coming in a person changes what lets them in without proving themself again. */
const FRESH_MS = 15 * 60_000
/** How long what emails said of whether they leave is believed. */
const CHECKED_MS = 5000
/**
 * What tells Wica that someone came in from this browser before: a stranger who tries passwords at
 * the same address then keeps nobody out of here.
 */
const DEVICE_COOKIE = 'wica_device'
const DEVICE_SECONDS = 400 * 24 * 60 * 60
const NAME_MAX = 100
const EMAIL_MAX = 320

const PASSWORD_REASONS = {
  TooShort:
    'Choose a password of at least 15 characters. A few words in a row are easy to remember.',
  TooLong: 'Choose a password of at most 128 characters.',
  TooCommon:
    'This password is among the first that someone would try. Choose a few words that have nothing to do with each other.',
} as const

type Body = Readonly<Record<string, unknown>>

/** The language of the page that asks, which its emails are written in too (ADR 0098). */
const pageLanguage = (c: Context) => languageAsked(c.req.header('accept-language'))

const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    {
      error,
      ...(reason === undefined ? {} : { reason: reasonIn(pageLanguage(c), reason) }),
    } satisfies ApiError,
    API_ERROR_STATUS[error] as 400,
  )

const textOf = (body: Body, name: string) => {
  const value = body[name]
  return typeof value === 'string' ? value : ''
}

/** The address in `body`, in lowercase, or `null` when it is none an email can go to. */
const addressOf = (body: Body) => {
  const address = textOf(body, 'email').trim().toLowerCase()
  return address.length <= EMAIL_MAX && isOneAddress(address) ? address : null
}

const nameOf = (body: Body) => {
  const name = textOf(body, 'name').trim()
  return name === '' || name.length > NAME_MAX ? null : name
}

/** Goes on with `work` after the answer, on a Worker as elsewhere. */
function afterAnswer(c: Context, work: Promise<unknown>): void {
  const kept = work.catch((cause: unknown) => console.error('could not finish a sign-in', cause))
  try {
    c.executionCtx.waitUntil(kept)
  } catch {
    // Only Workers end what goes on after an answer.
  }
}

const failed = (c: Context, failure: SignInFailure | { readonly _tag: string }) =>
  failure._tag === 'PersonDeactivated'
    ? refuse(c, 'PersonDeactivated', 'This account has no access to this Wica any more.')
    : failure._tag === 'SignUpClosed'
      ? refuse(c, 'SignUpClosed', 'New accounts need an invitation from an administrator.')
      : refuse(c, 'StorageUnavailable')

const ended = (c: Context) =>
  refuse(c, 'LinkEnded', 'This link was used already, or it is too old.')

export function wicaSignIn(options: WicaSignInOptions): SignIn {
  const { stores, now, interfaceAddress, blind } = options
  const { people } = stores
  const place = passkeyPlace(interfaceAddress)
  const { host } = new URL(interfaceAddress)
  const ceremonies = place && passkeyCeremonies(stores, place, now)
  const passwords = boundedChecks(options.passwords)
  const { take: takeTurn, next: nextTurn } = turns(stores.tries, blind, now)

  const link = async (
    kind: 'enter' | 'confirm',
    personId: string | null,
    email: string,
    lastsMs = EMAILED_LINK_MS,
  ): Promise<MadeLink> => {
    const made = await makeLink(
      stores.proofs,
      interfaceAddress,
      { kind, personId, email, lastsMs },
      now(),
    )
    if (!made.ok || made.value === null)
      throw new Error('could not keep a link', { cause: made.ok ? null : made.failure })
    return made.value
  }

  /** The person may come in by Wica from now on, such as one the SSO let in before. */
  const known = async (personId: string): Promise<Result<void, StorageFailure>> => {
    const linked = await people.link(personId, { provider: OWN_PROVIDER, subject: personId }, now())
    return linked.ok || linked.failure._tag !== 'IdentityTaken'
      ? (linked as Result<void, StorageFailure>)
      : ok(undefined)
  }

  /** The mark of a browser someone came in from: who it was, a name of its own, and its proof. */
  const markOf = async (personId: string, name: string) => {
    const proof = await blind(`device ${name} of ${personId}`)
    return proof.ok ? ok(`${name}.${proof.value}.${personId}`) : proof
  }
  const deviceIn = async (
    request: Request,
  ): Promise<Result<{ name: string; personId: string } | null, StorageFailure>> => {
    const mark = readCookie(request, DEVICE_COOKIE) ?? ''
    const [name = '', , ...rest] = mark.split('.')
    const personId = rest.join('.')
    if (name === '' || personId === '') return ok(null)
    const right = await markOf(personId, name)
    if (!right.ok) return right
    return ok((await sameSecret(right.value, mark)) ? { name, personId } : null)
  }

  /** The account a password opens, and the hash that opens it, from which its session is made. */
  type Opened = { readonly personId: string; readonly hash: string }
  type Tried = Result<
    Opened | null,
    StorageFailure | { _tag: 'Wait'; until: Date } | { _tag: 'TooBusy' }
  >

  /** The account of `rows` that `password` opens, once a turn of `counted` was taken for it. */
  const check = async (
    password: string,
    rows: readonly StoredPassword[],
    from: string,
    counted: readonly Counted[],
    among: (personId: string) => boolean = () => true,
  ): Promise<Tried> => {
    const turn = await takeTurn(...counted)
    if (!turn.ok) return turn
    if (turn.value instanceof Date) return fail({ _tag: 'Wait', until: turn.value })
    let right: readonly boolean[]
    try {
      right = await passwords.verify(
        from,
        password,
        rows.map((row) => row.hash),
      )
    } catch (cause) {
      if (!(cause instanceof TooBusy)) throw cause
      const back = await turn.value.back()
      return back.ok ? fail({ _tag: 'TooBusy' }) : back
    }
    const row = rows.find((it, i) => right[i] && among(it.personId))
    if (row === undefined) return ok(null)
    // A right one costs nothing, and gives nothing: what others tried here still counts, and so
    // does what this person tried at an address that others typed too.
    const back = await turn.value.back()
    if (!back.ok) return back
    let opens = row.hash
    if (passwords.outdated(row.hash)) {
      const others = rows.filter((it) => it !== row).map((it) => it.hash)
      try {
        const hash = await passwords.hash(from, password, others)
        const kept = await stores.passwords.set({ ...row, hash }, now(), {
          from: { kind: 'password', hash: row.hash },
        })
        if (!kept.ok) return kept
        if (kept.value) opens = hash
      } catch (cause) {
        // The next time they come in does it.
        if (!(cause instanceof TooBusy)) throw cause
      }
    }
    return ok({ personId: row.personId, hash: opens })
  }

  /** The account of the address that `password` opens. */
  const tryPassword = async (
    request: Request,
    source: Source,
    address: string,
    password: string,
  ): Promise<Tried> => {
    const [rows, device] = [await stores.passwords.ofAddress(address), await deviceIn(request)]
    if (!rows.ok) return rows
    if (!device.ok) return device
    const seen = device.value
    const from = seen === null ? (source ?? NOWHERE) : knownPlace(seen.personId)
    const tried = await check(
      password,
      rows.value,
      from,
      passwordTurns(address, source, isLong(password)),
    )
    if (tried.ok || tried.failure._tag !== 'Wait' || seen === null) return tried
    // Strangers used up what may be tried here, and this browser still opens the account it knows.
    if (!rows.value.some((row) => row.personId === seen.personId)) return tried
    const again = deviceTurns(seen.name)
    return check(password, rows.value, from, again, (id) => id === seen.personId)
  }

  /** The answer to a password that could not be tried. */
  const untried = (
    c: Context,
    failure: Extract<Tried, { readonly ok: false }>['failure'],
  ): Response => {
    if (failure._tag === 'TooBusy')
      return refuse(
        c,
        'TooManyTries',
        'Too many people give a password at this moment. Try again in a few seconds.',
      )
    if (failure._tag !== 'Wait') return failed(c, failure)
    const minutes = Math.max(1, Math.ceil((failure.until.getTime() - now().getTime()) / 60_000))
    return refuse(
      c,
      'TooManyTries',
      `Too many wrong passwords were tried. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}, or come in another way.`,
    )
  }

  const inLine = fewAtOnce()
  /** Sends an email, and says in the log that it did not leave: the person may not learn it. */
  const send = async (sender: EmailSender, email: Email, goesFirst = true): Promise<boolean> => {
    const sent = await inLine(goesFirst, () => sender.send(email))
    if (!sent.ok) console.error('an email of a sign-in did not leave', sent.failure._tag)
    return sent.ok
  }

  let checked: { readonly at: number; readonly leaves: Promise<boolean> } | null = null
  /** Whether emails leave now, asked once for everyone who asks at the same time. */
  const leaves = (sender: EmailSender): Promise<boolean> => {
    const at = now().getTime()
    if (checked === null || Math.abs(at - checked.at) >= CHECKED_MS)
      checked = { at, leaves: sender.check().then((it) => it.ok) }
    return checked.leaves
  }

  /**
   * Sends the email `write` makes for the first of `ways` that has turns left, with the link it
   * holds, and says whether one had. An email that did not leave counts for nothing, and its link
   * serves nobody.
   */
  const sendCounted = async <W extends { readonly counted: readonly Counted[] }>(
    sender: EmailSender,
    ways: readonly W[],
    write: (way: W) => Promise<{ readonly email: Email; readonly link: MadeLink | null }>,
    /** Whether Wica knows whom it is for, whom strangers then keep waiting less. */
    goesFirst = true,
  ): Promise<boolean> => {
    for (const way of ways) {
      const turn = await takeTurn(...way.counted)
      if (!turn.ok) throw new Error('could not count an email', { cause: turn.failure })
      if (turn.value instanceof Date) continue
      const { email, link: made } = await write(way)
      if (await send(sender, email, goesFirst)) return true
      await turn.value.back()
      if (made !== null)
        await stores.proofs.take(await hashToken(made.token), ['enter', 'confirm'], now())
      return true
    }
    return false
  }

  /** Tells the person by email what changed, when Wica can. */
  const tell = (c: Context, to: string | null, changed: Changed) => {
    const sender = options.email()
    if (sender !== null && to !== null)
      afterAnswer(c, send(sender, changedEmail(sayIn(pageLanguage(c)), to, host, changed)))
  }

  /** The link of a token while it serves, with whom it is for. */
  const linkOf = async (
    token: string,
    take: boolean,
    kind: 'enter' | 'confirm',
  ): Promise<Result<{ email: string | null; person: Person | null } | null, StorageFailure>> => {
    const hash = await hashToken(token)
    const found = await (take
      ? stores.proofs.take(hash, [kind], now())
      : stores.proofs.read(hash, [kind], now()))
    if (!found.ok || found.value === null) return found as Result<null, StorageFailure>
    const { email, personId } = found.value
    // Someone may have confirmed the address since the link left, in another browser.
    const owner = personId === null && email !== null ? await people.byEmail(email) : ok(personId)
    if (!owner.ok) return owner
    if (owner.value === null) return ok({ email, person: null })
    const person = await people.get(owner.value)
    if (!person.ok) return person
    // A link to an address the person has left lets nobody in.
    const moved = kind === 'enter' && email !== null && person.value?.email !== email
    return ok(person.value === null || moved ? null : { email, person: person.value })
  }

  /** The hash of a new password, or why it is refused. */
  const hashed = async (
    c: Context,
    from: string,
    password: string,
    about: readonly string[],
    address: string,
    except?: string,
  ) => {
    const problem = passwordProblem(password, [...about, address, host])
    if (problem !== null) return refuse(c, 'PasswordRefused', PASSWORD_REASONS[problem])
    const rows = await stores.passwords.ofAddress(address)
    if (!rows.ok) return failed(c, rows.failure)
    const others = rows.value.filter((row) => row.personId !== except)
    try {
      return await passwords.hash(
        from,
        password,
        others.map((row) => row.hash),
      )
    } catch (cause) {
      if (cause instanceof TooBusy) return untried(c, { _tag: 'TooBusy' })
      throw cause
    }
  }

  return {
    way: 'wica',
    view: () => ({ way: 'wica', emailLinks: options.email() !== null, passkeys: place !== null }),
    linkFor: (personId, { lastsMs = GIVEN_LINK_MS, from } = {}) =>
      makeLink(
        stores.proofs,
        interfaceAddress,
        { kind: 'enter', personId, email: null, lastsMs },
        now(),
        from,
      ),
    async turnedAway() {
      const until = await nextTurn(TURNED_AWAY)
      if (!until.ok || until.value === null) return until
      return ok(new Date(until.value.getTime() - TURNED_AWAY_MS))
    },
    async tend() {
      const forgotten = await stores.proofs.forgetEnded(now())
      if (!forgotten.ok) return forgotten
      // An SSO that takes over later gives everyone time to come in through it.
      const since = await stores.wayIn.since('wica', now())
      return since.ok ? stores.tries.forgetBefore(now()) : since
    },
    routes(context: SignInContext) {
      const app = new Hono<{ Variables: { body: Body } }>()
      /** Lets the person in, in this browser, while `from` holds; `gone` answers when it ended. */
      const enter = async (
        c: Context,
        personId: string,
        from: Basis | null = null,
        gone: () => Response | Promise<Response> = () => refuse(c, 'Unauthenticated'),
        passkeyId: string | null = from?.kind === 'passkey' ? from.id : null,
      ) => {
        const entered = await context.enter(c.req.raw, personId, { passkeyId, from })
        if (!entered.ok)
          return entered.failure._tag === 'ProofEnded' ? gone() : failed(c, entered.failure)
        c.header('set-cookie', entered.value)
        const device = await deviceIn(c.req.raw)
        if (device.ok && device.value?.personId !== personId) {
          const mark = await markOf(personId, randomToken('d'))
          if (mark.ok)
            c.header(
              'set-cookie',
              setCookie(c.req.raw, DEVICE_COOKIE, mark.value, {
                maxAgeSeconds: DEVICE_SECONDS,
                path: '/auth/wica',
              }),
              { append: true },
            )
        }
        return c.body(null, 204)
      }
      const sourceOf = (c: Context): Source => context.source(c.req.raw)

      app.use('*', async (c, next) => {
        c.header('cache-control', 'no-store')
        // A form of another site sends no JSON without asking first, which Wica refuses it: nobody
        // is signed in to someone else's account from there.
        if (!/^application\/json\b/iu.test(c.req.header('content-type') ?? ''))
          return refuse(c, 'InvalidRequest')
        const body = (await c.req.json().catch(() => null)) as unknown
        if (typeof body !== 'object' || body === null) return refuse(c, 'InvalidRequest')
        c.set('body', body as Body)
        return next()
      })

      /** Who is signed in here, or an answer to send instead. */
      const signedIn = async (c: Context) => {
        const session = await context.session(c.req.raw)
        if (!session.ok) return failed(c, session.failure)
        if (session.value === null) return refuse(c, 'Unauthenticated')
        const person = await people.get(session.value.personId)
        if (!person.ok) return failed(c, person.failure)
        if (person.value === null) return refuse(c, 'Unauthenticated')
        const { signedInAt, passkeyId, tokenHash } = session.value
        const from = { kind: 'session', tokenHash } as const
        return { person: person.value, signedInAt, passkeyId, from }
      }

      /**
       * The person signed in, once they proved lately that it is them: they came in a moment ago,
       * or give their password again.
       */
      const proved = async (c: Context<{ Variables: { body: Body } }>) => {
        const found = await signedIn(c)
        if (found instanceof Response) return found
        if (now().getTime() - found.signedInAt.getTime() <= FRESH_MS) return found
        const current = textOf(c.var.body, 'current')
        const kept = await stores.passwords.of(found.person.id)
        if (!kept.ok) return failed(c, kept.failure)
        if (current === '' || kept.value === null) return refuse(c, 'SignInAgain')
        const { id } = found.person
        // Theirs alone is checked and counted: it says nothing of others who typed the address.
        const opened = await check(current, [kept.value], knownPlace(id), ownTurns(id))
        if (!opened.ok) return untried(c, opened.failure)
        return opened.value === null ? refuse(c, 'WrongPassword') : found
      }

      // -------------------------------------------------------------------------------------
      // Links

      app.post('/link', async (c) => {
        const address = addressOf(c.var.body)
        if (address === null) return refuse(c, 'InvalidRequest', 'Give your email address.')
        const say = sayIn(pageLanguage(c))
        const sender = options.email()
        if (sender === null) return refuse(c, 'NotOffered')
        // Whether emails leave at all is told, since it is the same for every address.
        if (!(await leaves(sender)))
          return refuse(
            c,
            'EmailUnavailable',
            'This Wica cannot send emails now. Try again later, or tell its administrator.',
          )
        const source = sourceOf(c)
        const asked = await takeTurn(LINKS_ASKED)
        if (!asked.ok) return failed(c, asked.failure)
        const answer = async () => {
          const [personId, invited, admitted, typed, served, lasting, device] = [
            await people.byEmail(address),
            await stores.signUp.invited(address),
            await context.admits(address),
            await stores.passwords.ofAddress(address),
            await stores.proofs.serves('enter', address, now()),
            await stores.proofs.serves(
              'enter',
              address,
              new Date(now().getTime() + EMAILED_LINK_MS),
            ),
            await deviceIn(c.req.raw),
          ]
          if (
            !personId.ok ||
            !invited.ok ||
            !admitted.ok ||
            !typed.ok ||
            !served.ok ||
            !lasting.ok ||
            !device.ok
          )
            throw new Error('could not read who may come in')
          const expected = personId.value !== null || invited.value
          const enters = personId.value !== null || admitted.value
          const theirs = device.value !== null && device.value.personId === personId.value
          const left = await sendCounted(
            sender,
            linkTurns(address, source, {
              known: expected,
              served: served.value || !enters,
              lasting: lasting.value,
              device: theirs ? (device.value?.name ?? null) : null,
            }),
            async ({ long }) => {
              const lastsMs = long ? GIVEN_LINK_MS : EMAILED_LINK_MS
              const made = enters ? await link('enter', personId.value, address, lastsMs) : null
              const url = made?.url ?? null
              const email =
                personId.value === null && typed.value.length > 0
                  ? unconfirmedEmail(say, address, host, url)
                  : url === null
                    ? noAccountEmail(say, address, host)
                    : enterEmail(say, address, host, url, lastsMs)
              return { email, link: made }
            },
            expected,
          )
          // Without an invitation, nobody new was to come in.
          if (left || expected || !enters) return
          const none = await nextTurn(ANYONE)
          if (none.ok && none.value !== null) await takeTurn(TURNED_AWAY)
        }
        // The answer is the same for any address, one that had an email a moment ago included.
        afterAnswer(c, answer())
        return c.json({ busy: asked.value instanceof Date } satisfies LinkAskedView, 202)
      })

      // Reading a link leaves it as it is, so that a mail server that opens links uses none up.
      app.post('/link/read', async (c) => {
        const token = textOf(c.var.body, 'token')
        for (const kind of ['enter', 'confirm'] as const) {
          const found = await linkOf(token, false, kind)
          if (!found.ok) return failed(c, found.failure)
          if (found.value !== null)
            return c.json({
              kind,
              email: found.value.email,
              name: found.value.person?.name ?? null,
            } satisfies LinkView)
        }
        return ended(c)
      })

      app.post('/link/enter', async (c) => {
        const token = textOf(c.var.body, 'token')
        const read = await linkOf(token, false, 'enter')
        if (!read.ok) return failed(c, read.failure)
        if (read.value === null) return ended(c)
        // What is wrong with the name is told before the link is used up.
        const name = nameOf(c.var.body)
        if (read.value.person === null && name === null) return refuse(c, 'InvalidName')
        if (read.value.person !== null) {
          const { id } = read.value.person
          const linked = await known(id)
          if (!linked.ok) return failed(c, linked.failure)
          const hash = await hashToken(token)
          return enter(c, id, { kind: 'link', hash, now: now() }, () => ended(c))
        }
        const taken = await linkOf(token, true, 'enter')
        if (!taken.ok) return failed(c, taken.failure)
        // Someone made the account from another link at the same moment.
        if (taken.value === null || taken.value.person !== null) return ended(c)
        const { email } = taken.value
        if (email === null || name === null) return ended(c)
        // The invitation may have been withdrawn since the link left.
        const admitted = await context.admits(email)
        if (!admitted.ok) return failed(c, admitted.failure)
        if (!admitted.value) return failed(c, { _tag: 'SignUpClosed' })
        const joined = await context.join(c.req.raw, { name, email }, (subject) => ({
          provider: OWN_PROVIDER,
          subject,
        }))
        // Someone made the account from another link at the same moment.
        if (!joined.ok)
          return joined.failure._tag === 'StorageUnavailable' ? failed(c, joined.failure) : ended(c)
        const arrived = await context.arrived(email)
        if (!arrived.ok) return failed(c, arrived.failure)
        return enter(c, joined.value.personId)
      })

      app.post('/email', async (c) => {
        const address = addressOf(c.var.body)
        if (address === null) return refuse(c, 'InvalidRequest', 'Give an email address.')
        const say = sayIn(pageLanguage(c))
        const sender = options.email()
        if (sender === null) return refuse(c, 'NotOffered')
        const found = await proved(c)
        if (found instanceof Response) return found
        if (!(await leaves(sender)))
          return refuse(c, 'EmailUnavailable', 'This Wica cannot send emails now. Try again later.')
        const { id } = found.person
        afterAnswer(
          c,
          sendCounted(sender, [{ counted: confirmTurns(id, address) }], async () => {
            const owner = await people.byEmail(address)
            if (!owner.ok) throw new Error('could not read the accounts')
            if (owner.value !== null && owner.value !== id)
              return { email: takenEmail(say, address, host), link: null }
            const made = await link('confirm', id, address)
            const email = confirmEmail(say, address, host, made.url, EMAILED_LINK_MS)
            return { email, link: made }
          }),
        )
        return c.body(null, 202)
      })

      app.post('/link/confirm', async (c) => {
        const token = textOf(c.var.body, 'token')
        const read = await linkOf(token, false, 'confirm')
        if (!read.ok) return failed(c, read.failure)
        if (read.value === null || read.value.person === null) return ended(c)
        const found = await signedIn(c)
        if (found instanceof Response) return found
        // A link sent to a wrong address must not give that address the account it came from.
        if (found.person.id !== read.value.person.id) return refuse(c, 'OtherPerson')
        const taken = await linkOf(token, true, 'confirm')
        if (!taken.ok) return failed(c, taken.failure)
        if (taken.value === null || taken.value.email === null) return ended(c)
        const { id, email: before } = found.person
        const { email } = taken.value
        const set = await people.setEmail(id, email, found.from)
        if (!set.ok) return set.failure._tag === 'EmailTaken' ? ended(c) : failed(c, set.failure)
        if (!set.value) return refuse(c, 'Unauthenticated')
        for (const step of [
          () => stores.passwords.readdress(id, email),
          () => stores.proofs.forgetOf(id),
        ]) {
          const done = await step()
          if (!done.ok) return failed(c, done.failure)
        }
        if (before !== null && before !== email) tell(c, before, 'email')
        return c.body(null, 204)
      })

      // -------------------------------------------------------------------------------------
      // Passwords

      app.post('/password/enter', async (c) => {
        const address = textOf(c.var.body, 'email').trim().toLowerCase()
        const password = textOf(c.var.body, 'password')
        if (address === '' || password === '' || address.length > EMAIL_MAX)
          return refuse(c, 'InvalidRequest', 'Give your email address and your password.')
        // No password is longer, and a longer text would only make Wica work.
        if (password.length > 1000) return refuse(c, 'WrongPassword')
        const wrong = () =>
          refuse(c, 'WrongPassword', 'This email address and this password do not go together.')
        const attempt = async (gone: () => Response | Promise<Response>): Promise<Response> => {
          const opened = await tryPassword(c.req.raw, sourceOf(c), address, password)
          if (!opened.ok) return untried(c, opened.failure)
          if (opened.value === null) return wrong()
          const { personId, hash } = opened.value
          return enter(c, personId, { kind: 'password', hash }, gone)
        }
        // Another sign-in may have kept the same password in a newer form at the same moment.
        return attempt(() => attempt(wrong))
      })

      // Only while no email leaves: otherwise a link makes the account, and confirms the address.
      app.post('/password/create', async (c) => {
        if (options.email() !== null) return refuse(c, 'NotOffered')
        const address = addressOf(c.var.body)
        const name = nameOf(c.var.body)
        const password = textOf(c.var.body, 'password')
        if (address === null) return refuse(c, 'InvalidRequest', 'Give your email address.')
        if (name === null) return refuse(c, 'InvalidName')
        const problem = passwordProblem(password, [name, address, host])
        if (problem !== null) return refuse(c, 'PasswordRefused', PASSWORD_REASONS[problem])
        // Someone who made their account already comes in to it, instead of making another.
        const opened = await tryPassword(c.req.raw, sourceOf(c), address, password)
        if (!opened.ok) return untried(c, opened.failure)
        if (opened.value !== null)
          return enter(c, opened.value.personId, { kind: 'password', hash: opened.value.hash })
        const admitted = await context.admits(address)
        if (!admitted.ok) return failed(c, admitted.failure)
        if (!admitted.value) return failed(c, { _tag: 'SignUpClosed' })
        const hash = await hashed(c, sourceOf(c) ?? NOWHERE, password, [name], address)
        if (hash instanceof Response) return hash
        const joined = await context.join(c.req.raw, { name }, (subject) => ({
          provider: OWN_PROVIDER,
          subject,
        }))
        if (!joined.ok) return failed(c, { _tag: 'StorageUnavailable' })
        const { personId, undo } = joined.value
        const kept = await stores.passwords.set({ personId, address, hash }, now())
        const arrived = kept.ok ? await context.arrived(address) : kept
        if (!arrived.ok) {
          // Nobody could come in to an account without its password.
          await undo()
          return failed(c, arrived.failure)
        }
        return enter(c, personId, { kind: 'password', hash })
      })

      app.post('/password/set', async (c) => {
        const found = await proved(c)
        if (found instanceof Response) return found
        const { person } = found
        const before = await stores.passwords.of(person.id)
        if (!before.ok) return failed(c, before.failure)
        const address = person.email ?? before.value?.address ?? addressOf(c.var.body)
        if (address === null)
          return refuse(c, 'InvalidRequest', 'Give the email address you will type with it.')
        const hash = await hashed(
          c,
          knownPlace(person.id),
          textOf(c.var.body, 'password'),
          [person.name],
          address,
          person.id,
        )
        if (hash instanceof Response) return hash
        const linked = await known(person.id)
        if (!linked.ok) return failed(c, linked.failure)
        // Whoever was in with the former password is out, and so are the links to come in.
        const set = await stores.passwords.set({ personId: person.id, address, hash }, now(), {
          from: found.from,
          alone: true,
        })
        if (!set.ok) return failed(c, set.failure)
        if (!set.value) return refuse(c, 'Unauthenticated')
        tell(c, person.email, 'password')
        return enter(c, person.id, { kind: 'password', hash }, undefined, found.passkeyId)
      })

      // -------------------------------------------------------------------------------------
      // Passkeys

      if (ceremonies) {
        app.post('/passkey/options', async (c) => {
          const asked = await ceremonies.toEnter()
          return asked.ok ? c.json(asked.value) : failed(c, asked.failure)
        })

        app.post('/passkey/enter', async (c) => {
          const entered = await ceremonies.enter(c.var.body.response)
          if (!entered.ok) return failed(c, entered.failure)
          const unknown = () =>
            refuse(c, 'NotFound', 'No account here has this passkey any more. Come in another way.')
          if ('refused' in entered.value)
            return entered.value.refused === 'unknown'
              ? unknown()
              : refuse(
                  c,
                  'PasskeyRefused',
                  'This passkey did not work. Try again, or come in another way.',
                )
          const { personId, passkeyId } = entered.value
          return enter(c, personId, { kind: 'passkey', id: passkeyId }, unknown)
        })

        app.post('/passkey/new', async (c) => {
          const found = await proved(c)
          if (found instanceof Response) return found
          const { id, name, email } = found.person
          const password = await stores.passwords.of(id)
          if (!password.ok) return failed(c, password.failure)
          const label = email ?? password.value?.address ?? name
          const asked = await ceremonies.toAdd({ id, name, label })
          return asked.ok ? c.json(asked.value) : failed(c, asked.failure)
        })

        // Its options were given a moment ago to someone who proved who they are, and serve once.
        app.post('/passkey/add', async (c) => {
          const found = await signedIn(c)
          if (found instanceof Response) return found
          const { id, email } = found.person
          const linked = await known(id)
          if (!linked.ok) return failed(c, linked.failure)
          const added = await ceremonies.add(
            id,
            c.var.body.response,
            textOf(c.var.body, 'name'),
            found.from,
          )
          if (!added.ok) return failed(c, added.failure)
          if (added.value === null)
            return refuse(c, 'PasskeyRefused', 'This device did not make a passkey. Try again.')
          tell(c, email, 'passkey')
          const { name, createdAt } = added.value
          return c.json(
            {
              id: added.value.id,
              name,
              createdAt: createdAt.toISOString(),
              usedAt: null,
            } satisfies PasskeyView,
            201,
          )
        })
      }

      return new Hono().route('/', app)
    },
  }
}
