import { type Context, Hono } from 'hono'
import type {
  ApiError,
  ApiErrorTag,
  LinkView,
  PasskeyView,
} from '@workers-intelligence-commons/wica-client/api'
import { API_ERROR_STATUS } from '@workers-intelligence-commons/wica-client/api'
import { type Email, type EmailSender, isOneAddress } from '../../../email/port.ts'
import { fail, ok, type Result } from '../../../result.ts'
import { EMAILED_LINK_MS, GIVEN_LINK_MS, makeLink } from '../../links.ts'
import {
  type AuthStores,
  type PasswordHasher,
  type Person,
  type SignIn,
  type SignInContext,
  type SignInFailure,
  type StorageFailure,
  WICA_IDENTITY,
} from '../../port.ts'
import { hashToken } from '../../tokens.ts'
import { passkeyCeremonies, passkeyPlace } from './passkeys.ts'
import { passwordProblem } from './password-rules.ts'
import {
  type Changed,
  changedEmail,
  confirmEmail,
  enterEmail,
  noAccountEmail,
  takenEmail,
  unconfirmedEmail,
} from './texts.ts'
import { signInTries } from './tries.ts'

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
}

/** How long after coming in a person changes what lets them in without proving themself again. */
const FRESH_MS = 15 * 60_000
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

const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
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

/** Sends an email, and says in the log that it did not leave: the person may not learn it. */
const send = async (sender: EmailSender, email: Email) => {
  const sent = await sender.send(email)
  if (!sent.ok) console.error('an email of a sign-in did not leave', sent.failure._tag)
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
  const { stores, now, interfaceAddress, passwords } = options
  const { people } = stores
  const place = passkeyPlace(interfaceAddress)
  const { host } = new URL(interfaceAddress)
  const ceremonies = place && passkeyCeremonies(stores, place, now)
  const tries = signInTries(stores.tries, now)

  const link = async (
    kind: 'enter' | 'confirm',
    personId: string | null,
    email: string,
  ): Promise<string> => {
    const made = await makeLink(
      stores.proofs,
      interfaceAddress,
      { kind, personId, email, lastsMs: EMAILED_LINK_MS },
      now(),
    )
    if (!made.ok) throw new Error('could not keep a link', { cause: made.failure })
    return made.value.url
  }

  /** The person may come in by Wica from now on, such as one the SSO let in before. */
  const known = async (personId: string): Promise<Result<void, StorageFailure>> => {
    const linked = await people.link(
      personId,
      { provider: WICA_IDENTITY, subject: personId },
      now(),
    )
    return linked.ok || linked.failure._tag !== 'IdentityTaken'
      ? (linked as Result<void, StorageFailure>)
      : ok(undefined)
  }

  /** The rows of the address that `password` opens; counted, and refused after too many. */
  const tryPassword = async (
    address: string,
    password: string,
    among: (personId: string) => boolean = () => true,
  ): Promise<Result<string | null, StorageFailure | { _tag: 'Wait'; until: Date | null }>> => {
    const turn = await tries.password(address)
    if (!turn.ok) return turn
    if ('until' in turn.value) return fail({ _tag: 'Wait', until: turn.value.until })
    const rows = await stores.passwords.ofAddress(address)
    if (!rows.ok) return rows
    const right = await passwords.verify(
      password,
      rows.value.map((row) => row.hash),
    )
    const row = rows.value.find((it, i) => right[i] && among(it.personId))
    if (row === undefined) return ok(null)
    const cleared = await turn.value.right(rows.value.length === 1)
    if (!cleared.ok) return cleared
    if (passwords.outdated(row.hash)) {
      const others = rows.value.filter((it) => it !== row).map((it) => it.hash)
      const hash = await passwords.hash(password, others)
      const kept = await stores.passwords.set({ ...row, hash }, now())
      if (!kept.ok) return kept
    }
    return ok(row.personId)
  }

  const waits = (c: Context, until: Date | null) => {
    const minutes = until && Math.ceil((until.getTime() - now().getTime()) / 60_000)
    return refuse(
      c,
      'TooManyTries',
      minutes === null
        ? 'Too many wrong passwords were tried for this address. Come in another way, or ask an administrator for a link.'
        : `Too many wrong passwords were tried for this address. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`,
    )
  }

  /** Tells the person by email what changed, when Wica can. */
  const tell = (c: Context, to: string | null, changed: Changed) => {
    const sender = options.email()
    if (sender !== null && to !== null)
      afterAnswer(c, send(sender, changedEmail(to, host, changed)))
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
    return passwords.hash(
      password,
      others.map((row) => row.hash),
    )
  }

  return {
    way: 'wica',
    view: () => ({ way: 'wica', emailLinks: options.email() !== null, passkeys: place !== null }),
    linkFor: (personId, lastsMs = GIVEN_LINK_MS) =>
      makeLink(
        stores.proofs,
        interfaceAddress,
        { kind: 'enter', personId, email: null, lastsMs },
        now(),
      ),
    routes(context: SignInContext) {
      const app = new Hono<{ Variables: { body: Body } }>()
      /** Lets the person in, in this browser. */
      const enter = async (c: Context, personId: string) => {
        const entered = await context.enter(c.req.raw, personId)
        if (!entered.ok) return failed(c, entered.failure)
        c.header('set-cookie', entered.value)
        return c.body(null, 204)
      }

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
        return { person: person.value, signedInAt: session.value.signedInAt }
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
        const { address } = kept.value
        const opened = await tryPassword(address, current, (id) => id === found.person.id)
        if (!opened.ok)
          return opened.failure._tag === 'Wait'
            ? waits(c, opened.failure.until)
            : failed(c, opened.failure)
        return opened.value === null ? refuse(c, 'WrongPassword') : found
      }

      // -------------------------------------------------------------------------------------
      // Links

      app.post('/link', async (c) => {
        const address = addressOf(c.var.body)
        if (address === null) return refuse(c, 'InvalidRequest', 'Give your email address.')
        const sender = options.email()
        if (sender === null) return refuse(c, 'NotOffered')
        const may = await tries.email(address)
        if (!may.ok) return failed(c, may.failure)
        // One left a moment ago: the answer is the same, for any address.
        if (!may.value) return c.body(null, 202)
        // Whether emails leave at all is told, since it is the same for every address.
        const reached = await sender.check()
        if (!reached.ok)
          return refuse(
            c,
            'EmailUnavailable',
            'This Wica cannot send emails now. Try again later, or tell its administrator.',
          )
        const write = async (): Promise<Email | null> => {
          const personId = await people.byEmail(address)
          if (!personId.ok) throw new Error('could not read the accounts')
          if (personId.value !== null) {
            const url = await link('enter', personId.value, address)
            return enterEmail(address, host, url, EMAILED_LINK_MS / 60_000)
          }
          const admitted = await context.admits(address)
          const typed = await stores.passwords.ofAddress(address)
          if (!admitted.ok || !typed.ok) throw new Error('could not read who may have an account')
          const url = admitted.value ? await link('enter', null, address) : null
          if (typed.value.length > 0) return unconfirmedEmail(address, host, url)
          return url === null
            ? noAccountEmail(address, host)
            : enterEmail(address, host, url, EMAILED_LINK_MS / 60_000)
        }
        afterAnswer(
          c,
          write().then((email) => email && send(sender, email)),
        )
        return c.body(null, 202)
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
        const taken = await linkOf(token, true, 'enter')
        if (!taken.ok) return failed(c, taken.failure)
        if (taken.value === null) return ended(c)
        const { person, email } = taken.value
        if (person !== null) {
          const linked = await known(person.id)
          if (!linked.ok) return failed(c, linked.failure)
          const password = await stores.passwords.of(person.id)
          if (!password.ok) return failed(c, password.failure)
          if (password.value) {
            const again = await tries.passwordAgain(password.value.address)
            if (!again.ok) return failed(c, again.failure)
          }
          return enter(c, person.id)
        }
        if (email === null || name === null) return ended(c)
        // The invitation may have been withdrawn since the link left.
        const admitted = await context.admits(email)
        if (!admitted.ok) return failed(c, admitted.failure)
        if (!admitted.value) return failed(c, { _tag: 'SignUpClosed' })
        const id = crypto.randomUUID()
        const created = await people.createWithIdentity(
          { id, name, email, at: now() },
          { provider: WICA_IDENTITY, subject: id },
        )
        // Someone made the account from another link at the same moment.
        if (!created.ok)
          return created.failure._tag === 'StorageUnavailable'
            ? failed(c, created.failure)
            : ended(c)
        const arrived = await context.arrived(email)
        if (!arrived.ok) return failed(c, arrived.failure)
        return enter(c, id)
      })

      app.post('/email', async (c) => {
        const address = addressOf(c.var.body)
        if (address === null) return refuse(c, 'InvalidRequest', 'Give an email address.')
        const sender = options.email()
        if (sender === null) return refuse(c, 'NotOffered')
        const found = await proved(c)
        if (found instanceof Response) return found
        const may = await tries.email(address)
        if (!may.ok) return failed(c, may.failure)
        if (!may.value) return c.body(null, 202)
        const reached = await sender.check()
        if (!reached.ok)
          return refuse(c, 'EmailUnavailable', 'This Wica cannot send emails now. Try again later.')
        const { id } = found.person
        const write = async () => {
          const owner = await people.byEmail(address)
          if (!owner.ok) throw new Error('could not read the accounts')
          if (owner.value !== null && owner.value !== id) return takenEmail(address, host)
          const url = await link('confirm', id, address)
          return confirmEmail(address, host, url, EMAILED_LINK_MS / 60_000)
        }
        afterAnswer(
          c,
          write().then((email) => send(sender, email)),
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
        const set = await people.setEmail(id, email)
        if (!set.ok) return set.failure._tag === 'EmailTaken' ? ended(c) : failed(c, set.failure)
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
        const opened = await tryPassword(address, password)
        if (!opened.ok)
          return opened.failure._tag === 'Wait'
            ? waits(c, opened.failure.until)
            : failed(c, opened.failure)
        return opened.value === null
          ? refuse(c, 'WrongPassword', 'This email address and this password do not go together.')
          : enter(c, opened.value)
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
        const opened = await tryPassword(address, password)
        if (!opened.ok)
          return opened.failure._tag === 'Wait'
            ? waits(c, opened.failure.until)
            : failed(c, opened.failure)
        if (opened.value !== null) return enter(c, opened.value)
        const admitted = await context.admits(address)
        if (!admitted.ok) return failed(c, admitted.failure)
        if (!admitted.value) return failed(c, { _tag: 'SignUpClosed' })
        const hash = await hashed(c, password, [name], address)
        if (hash instanceof Response) return hash
        const id = crypto.randomUUID()
        const created = await people.createWithIdentity(
          { id, name, at: now() },
          { provider: WICA_IDENTITY, subject: id },
        )
        if (!created.ok) return failed(c, { _tag: 'StorageUnavailable' })
        const kept = await stores.passwords.set({ personId: id, address, hash }, now())
        const arrived = kept.ok ? await context.arrived(address) : kept
        if (!arrived.ok) {
          // Nobody could come in to an account without its password.
          await people.erase(id)
          return failed(c, arrived.failure)
        }
        // Others may have typed the same address: making accounts must not give tries at theirs.
        const rows = await stores.passwords.ofAddress(address)
        if (!rows.ok) return failed(c, rows.failure)
        if (rows.value.length === 1) {
          const again = await tries.passwordAgain(address)
          if (!again.ok) return failed(c, again.failure)
        }
        return enter(c, id)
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
          textOf(c.var.body, 'password'),
          [person.name],
          address,
          person.id,
        )
        if (hash instanceof Response) return hash
        for (const step of [
          () => known(person.id),
          () => stores.passwords.set({ personId: person.id, address, hash }, now()),
          // Whoever was in with the former password is out, and so are the links to come in.
          () => stores.proofs.forgetOf(person.id),
          () => stores.sessions.closeAll(person.id),
        ]) {
          const done = await step()
          if (!done.ok) return failed(c, done.failure)
        }
        tell(c, person.email, 'password')
        return enter(c, person.id)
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
          if ('refused' in entered.value)
            return refuse(
              c,
              entered.value.refused === 'unknown' ? 'NotFound' : 'PasskeyRefused',
              entered.value.refused === 'unknown'
                ? 'No account here has this passkey any more. Come in another way.'
                : 'This passkey did not work. Try again, or come in another way.',
            )
          const password = await stores.passwords.of(entered.value.personId)
          if (!password.ok) return failed(c, password.failure)
          if (password.value) {
            const again = await tries.passwordAgain(password.value.address)
            if (!again.ok) return failed(c, again.failure)
          }
          return enter(c, entered.value.personId)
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
          const added = await ceremonies.add(id, c.var.body.response, textOf(c.var.body, 'name'))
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
