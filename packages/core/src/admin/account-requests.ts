// A guest asks for an account where the administrators decide who has one (ADR 0097): the guest asks
// and reads where they stand, and an administrator answers, which an agent may only propose to accept.

import type {
  AccountRequestsView,
  OwnAccountRequestView,
} from '@workers-intelligence-commons/wica-client/api'
import type {
  AccountRequest,
  AuthStores,
  Rate,
  ScimSetting,
  SignIn,
  SignUpStore,
  StorageFailure,
} from '../auth/port.ts'
import { type AccessStore, type Authorization, rightsOf } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { ok, type Result } from '../result.ts'
import {
  idOf,
  NOTHING,
  object,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { emailOf } from './emails.ts'

const HOUR = 3_600_000
/** How long someone who was refused waits before they ask again. */
export const REFUSED_FOR_MS = 7 * 24 * HOUR
/** What one guest asks, the corrections of their address included. */
const BY_GUEST: Rate = { atOnce: 3, everyMs: 4 * HOUR }
/** What comes from one place, such as everyone in a room with one connection. */
const FROM_PLACE: Rate = { atOnce: 10, everyMs: HOUR }
/** What the guests of one link ask, so that one that circulates does not fill the hall. */
const BY_LINK: Rate = { atOnce: 10, everyMs: 3 * HOUR }
/** What everyone asks together. */
const BY_ALL: Rate = { atOnce: 50, everyMs: HOUR / 2 }

export type AccountRequestOptions = {
  readonly authorization: Authorization
  readonly orgs: OrgStore
  readonly signUp: SignUpStore
  readonly tries: AuthStores['tries']
  /** What brought a guest here. */
  readonly access: Pick<AccessStore, 'sharedWith' | 'of'>
  /** How people come in; `null` on a Wica of one person, where nobody asks for an account. */
  readonly signIn: Pick<SignIn, 'way'> | null
  /** The directory of the SSO, which then decides who has an account. */
  readonly scim?: () => ScimSetting | null
  /** Where on the network a request comes from; `null` when nothing tells it. */
  readonly placeOf: (request: Request) => string | null
  readonly now: () => Date
}

const unavailable = () => new Refusal('StorageUnavailable')
const EMAIL = text('The email address the guest gave.')

export function accountRequestServices(options: AccountRequestOptions): readonly Service[] {
  const { orgs, signUp, tries, access, signIn, now } = options
  const { deny } = rightsOf(options.authorization, orgs)
  const administers = ({ principal }: ServiceCall) =>
    deny(principal, 'instance.administer', { kind: 'instance' })

  /** Whether an account is asked for here: the administrators alone decide who has one. */
  async function isOpen(): Promise<Result<boolean, { readonly _tag: string }>> {
    if (signIn === null || (signIn.way === 'sso' && options.scim?.() != null)) return ok(false)
    const [mode, admins] = await Promise.all([signUp.mode(), orgs.instanceAdmins()])
    if (!mode.ok) return mode
    if (!admins.ok) return admins
    // While nobody administers this Wica, anyone creates an account (ADR 0040).
    return ok(mode.value === 'invitation' && admins.value.length > 0)
  }

  const viewOf = (request: AccountRequest | null): OwnAccountRequestView => {
    if (request === null) return { state: 'open' }
    const { email, answer, answeredAt } = request
    if (answer !== 'refused') return { state: answer ?? 'waiting', email }
    const again = new Date((answeredAt?.getTime() ?? 0) + REFUSED_FOR_MS)
    return again <= now()
      ? { state: 'open' }
      : { state: 'refused', email, again: again.toISOString() }
  }

  /** The links the guest came by. */
  async function linksOf(personId: string): Promise<ReadonlySet<string> | null> {
    const shared = await access.sharedWith({ personId, organizationIds: [] })
    if (!shared.ok) return null
    const links = new Set<string>()
    for (const { kind, id, to: whom } of shared.value) {
      if (whom.kind !== 'person') continue
      const given = await access.of(kind, id)
      if (!given.ok) return null
      for (const { to, link } of given.value)
        if (link !== undefined && to.kind === 'person' && to.personId === personId) links.add(link)
    }
    return links
  }

  /** Takes a turn of everything that is limited; false when one has none left. */
  async function takesTurns(
    call: ServiceCall,
    links: ReadonlySet<string>,
  ): Promise<Result<boolean, StorageFailure>> {
    const place = call.request ? options.placeOf(call.request) : null
    const turns: (readonly [string, Rate])[] = [
      [`account-asked-by:${call.person}`, BY_GUEST],
      ...(place === null ? [] : [[`account-asked-from:${place}`, FROM_PLACE] as const]),
      ...[...links].map((link) => [`account-asked-link:${link}`, BY_LINK] as const),
      ['account-asked', BY_ALL],
    ]
    for (const [key, rate] of turns) {
      const wait = await tries.take(key, rate, now())
      if (!wait.ok) return wait
      if (wait.value !== null) return ok(false)
    }
    return ok(true)
  }

  const answers =
    (answer: 'accepted' | 'refused'): Service['run'] =>
    async ({ person }, input) => {
      const open = await isOpen()
      if (!open.ok) return unavailable()
      if (!open.value) return new Refusal('NotOffered', 'Nobody asks for an account here now.')
      const done = await signUp.answer(idOf(input.email), answer, { personId: person, at: now() })
      if (!done.ok) return unavailable()
      return done.value
        ? null
        : new Refusal('NotFound', 'Nobody waits for an account with this address any more.')
    }

  return [
    {
      name: 'read_my_account_request',
      kind: 'answer',
      right: 'conversation.see',
      description: 'For a guest: read where the account they asked for stands.',
      input: NOTHING,
      async run({ person }) {
        const [guest, open, asked] = await Promise.all([
          options.authorization.isGuest(person),
          isOpen(),
          signUp.requestOf(person),
        ])
        if (!guest.ok || !open.ok || !asked.ok) return unavailable()
        return guest.value && open.value
          ? viewOf(asked.value)
          : ({ state: 'closed' } satisfies OwnAccountRequestView)
      },
    },
    {
      name: 'ask_for_account',
      kind: 'answer',
      right: 'conversation.see',
      description: 'For a guest: ask the administrators of this Wica for an account.',
      input: object({ email: text('The address the account will have.') }, ['email']),
      async run(call, input) {
        const { person } = call
        const [guest, open, asked] = await Promise.all([
          options.authorization.isGuest(person),
          isOpen(),
          signUp.requestOf(person),
        ])
        if (!guest.ok || !open.ok || !asked.ok) return unavailable()
        if (!guest.value || !open.value)
          return new Refusal('NotOffered', 'Nobody asks for an account here.')
        const email = emailOf(input.email)
        if (email instanceof Refusal) return email
        const before = viewOf(asked.value)
        const refused = new Refusal('Forbidden', 'Your request was not accepted. Ask again later.')
        if (before.state === 'refused') return refused
        // The same request sent again changes nothing, and takes no turn.
        if (before.state === 'waiting' && before.email === email.toLowerCase()) return before
        const links = await linksOf(person)
        if (links === null) return unavailable()
        const may = await takesTurns(call, links)
        if (!may.ok) return unavailable()
        if (!may.value)
          return new Refusal(
            'TooManyTries',
            'Too many requests were sent. Try again in a few hours.',
          )
        const at = now()
        // Whether an account has the address, or someone else asks with it, is never said.
        const kept = await signUp.ask(
          { personId: person, email, askedAt: at },
          new Date(at.getTime() - REFUSED_FOR_MS),
        )
        if (!kept.ok) return unavailable()
        return kept.value
          ? ({ state: 'waiting', email: email.toLowerCase() } satisfies OwnAccountRequestView)
          : refused
      },
    },
    {
      name: 'list_account_requests',
      kind: 'read',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: list the guests who ask for an account, by the address they gave.',
      input: NOTHING,
      async run() {
        const [open, waiting] = await Promise.all([isOpen(), signUp.requests()])
        if (!open.ok || !waiting.ok) return unavailable()
        return {
          requests: open.value
            ? waiting.value.map(({ email, askedAt }) => ({
                email,
                askedAt: askedAt.toISOString(),
              }))
            : [],
        } satisfies AccountRequestsView
      },
    },
    {
      name: 'accept_account_request',
      kind: 'permission',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: accept a guest who asks for an account, which invites their address.',
      input: object({ email: EMAIL }, ['email']),
      says:
        async (_call, { email }) =>
        (say) =>
          say('agreements', 'acceptAccount', { email: quoted(idOf(email)) }),
      run: answers('accepted'),
    },
    {
      // An agent may only propose to accept: the person refuses themself.
      name: 'refuse_account_request',
      kind: 'answer',
      administers: true,
      right: administers,
      description: 'For an administrator of this Wica: refuse a guest who asks for an account.',
      input: object({ email: EMAIL }, ['email']),
      run: answers('refused'),
    },
  ]
}
