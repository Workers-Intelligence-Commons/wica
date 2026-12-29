// Who people are to each other, as services (ADR 0056, 0085): the username someone is found by, the
// contacts, and blocking. There is no list of the people of a Wica: someone is found by typing their
// exact username, a name nobody has reads as one that blocked whoever looks, and both the looking
// and the asking are counted.

import type {
  ContactsView,
  PersonPageView,
  PersonView,
} from '@workers-intelligence-commons/wica-client/api'
import type { PeopleStore, SignInTryStore } from '../auth/port.ts'
import type { Rights } from '../authz/port.ts'
import type { Result } from '../result.ts'
import { NOTHING, object, Refusal, type Service, type ServiceCall, text } from '../services/port.ts'
import {
  type ContactStore,
  type Knowing,
  mayTake,
  readUsername,
  type RequestShare,
  type Usernames,
} from './port.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Usernames nobody has that someone may try. */
const LOOKS = { atOnce: 30, everyMs: 2 * MINUTE }
/** Requests someone may send. */
const ASKS = { atOnce: 20, everyMs: DAY / 20 }
/** How often someone may change their username: each one they had stays theirs. */
const NAMES = { atOnce: 5, everyMs: 7 * DAY }
/** How long a refusal holds before the same person may ask again. */
const REFUSED_MS = 30 * DAY
/** How long someone who read what is around them counts as there. */
export const HERE_MS = 60_000

export type ContactServicesOptions = {
  readonly store: ContactStore
  readonly names: Usernames
  readonly people: Pick<PeopleStore, 'get' | 'isGuest'>
  readonly rights: Pick<Rights, 'denyOwn'>
  readonly tries: Pick<SignInTryStore, 'take' | 'next'>
  /** Shares with `personId` what `from` promised them, as `from` may do now. */
  readonly open: (from: string, personId: string, share: RequestShare) => Promise<void>
  /** Takes back everything the two gave each other. */
  readonly part: (one: string, other: string) => Promise<Result<void, { readonly _tag: string }>>
  readonly now: () => Date
}

/** Whom someone knows is theirs alone, as their settings are. */
const RIGHT = 'settings.manage'

const unavailable = () => new Refusal('StorageUnavailable')
const did = (done: Result<boolean, { readonly _tag: string }>) =>
  !done.ok ? unavailable() : done.value ? null : new Refusal('NotFound')
const NOBODY = 'Nobody here has this username. Check it with them: it must be exact.'
const TOO_MANY = 'You did this too many times. Wait a little, then try again.'

const PERSON = text('Their exact username, such as `@sam`.')

/** The services of the contacts, and what sharing asks of them. */
export function contactServices(options: ContactServicesOptions): {
  readonly services: readonly Service[]
  readonly knows: Knowing
} {
  const { store, names, people, rights, tries, now } = options

  /** Whom the call names, with what they are to its person; anyone they may not find is nobody. */
  async function named({ person }: Pick<ServiceCall, 'person'>, value: unknown) {
    const username = readUsername(value)
    if (username === null) return new Refusal('UnknownPerson', NOBODY)
    const key = `usernames:${person}`
    const wait = await tries.next(key, LOOKS, now())
    if (!wait.ok) return unavailable()
    if (wait.value !== null) return new Refusal('TooManyTries', TOO_MANY)
    const id = await names.whose(username)
    if (!id.ok) return unavailable()
    if (id.value !== null) {
      const [found, between] = await Promise.all([
        people.get(id.value),
        store.between(person, id.value),
      ])
      if (!found.ok || !between.ok) return unavailable()
      if (
        found.value !== null &&
        found.value.deactivatedAt === null &&
        (!between.value.blocks || between.value.blocked)
      )
        return { found: found.value, between: between.value }
    }
    const counted = await tries.take(key, LOOKS, now())
    return counted.ok ? new Refusal('UnknownPerson', NOBODY) : unavailable()
  }
  const other = async (call: Pick<ServiceCall, 'person'>, value: unknown) => {
    const it = await named(call, value)
    if (it instanceof Refusal) return it
    return it.found.id === call.person ? new Refusal('InvalidRequest', 'This is you.') : it
  }
  /** Whoever has no account has no contact and no username, also with a bank (ADR 0089). */
  const mayKnow = async (call: ServiceCall) => {
    const refused = await rights.denyOwn(call.principal, RIGHT)
    if (refused) return refused
    const guest = await people.isGuest(call.person)
    if (!guest.ok) return unavailable()
    return guest.value
      ? new Refusal('Forbidden', 'Make an account first, to have a username and contacts.')
      : null
  }
  const nobody = async (call: ServiceCall, input: Readonly<Record<string, unknown>>) => {
    const refused = await mayKnow(call)
    if (refused) return refused
    const it = await other(call, input.person)
    return it instanceof Refusal ? it : null
  }

  async function views(ids: readonly string[]): Promise<ReadonlyMap<string, PersonView> | null> {
    const [called, here] = await Promise.all([
      names.of(ids),
      store.whoIsHere(ids, new Date(now().getTime() - HERE_MS)),
    ])
    if (!called.ok || !here.ok) return null
    const found = new Map<string, PersonView>()
    for (const id of ids) {
      const person = await people.get(id)
      if (!person.ok) return null
      if (person.value === null) continue
      found.set(id, {
        id,
        name: person.value.name,
        username: called.value.get(id) ?? null,
        // Everyone with an account has a username by now.
        ...(called.value.has(id) ? {} : { guest: true as const }),
        ...(here.value.has(id) ? { here: true as const } : {}),
      })
    }
    return found
  }

  const said = async (call: ServiceCall, value: unknown, words: (who: string) => string) => {
    const it = await other(call, value)
    if (it instanceof Refusal) return it
    const called = await names.of([it.found.id])
    if (!called.ok) return unavailable()
    return words(`@${called.value.get(it.found.id) ?? readUsername(value)}`)
  }

  /** Makes them contacts, and opens what was promised with the request. */
  async function accepted(person: string, from: string): Promise<boolean | null> {
    const shares = await store.accept(person, from, now())
    if (!shares.ok) return null
    if (shares.value === null) return false
    for (const share of shares.value) await options.open(from, person, share)
    return true
  }

  const change = (
    name: string,
    description: string,
    words: (who: string) => string,
    run: (
      call: ServiceCall,
      it: Exclude<Awaited<ReturnType<typeof other>>, Refusal>,
    ) => Promise<Refusal | null>,
  ): Service => ({
    name,
    kind: 'permission',
    right: nobody,
    description,
    input: object({ person: PERSON }, ['person']),
    says: (call, { person }) => said(call, person, words),
    async run(call, { person }) {
      const it = await other(call, person)
      return it instanceof Refusal ? it : run(call, it)
    },
  })
  const services: readonly Service[] = [
    {
      name: 'change_username',
      kind: 'permission',
      right: mayKnow,
      description:
        'Change the username of the person, by which others find them to share. It is unique on this Wica: 2 to 30 small letters, digits and hyphens. The ones they had before still lead to them.',
      input: object({ username: text('The new username, such as `sam`.') }, ['username']),
      async says(_call, input) {
        const username = readUsername(input.username)
        return username === null
          ? new Refusal('InvalidName', 'Use 2 to 30 small letters, digits and hyphens.')
          : `Take the username @${username}, by which others find you.`
      },
      async run({ person }, input) {
        const username = readUsername(input.username)
        if (username === null)
          return new Refusal('InvalidName', 'Use 2 to 30 small letters, digits and hyphens.')
        const mine = await names.of([person])
        if (!mine.ok) return unavailable()
        if (mine.value.get(person) === username) return { username }
        const taken = new Refusal(
          'NameTaken',
          `@${username} is taken, or looks too much like one that is.`,
        )
        // Whether it is free says as much as looking for whoever has it, so it counts the same.
        const look = await tries.take(`usernames:${person}`, LOOKS, now())
        if (!look.ok) return unavailable()
        if (look.value !== null) return new Refusal('TooManyTries', TOO_MANY)
        if (!mayTake(username)) return taken
        const whose = await names.whose(username)
        if (!whose.ok) return unavailable()
        if (whose.value !== null && whose.value !== person) return taken
        const wait = await tries.take(`username-of:${person}`, NAMES, now())
        if (!wait.ok) return unavailable()
        if (wait.value !== null) return new Refusal('TooManyTries', TOO_MANY)
        const done = await store.take(person, username, now())
        if (!done.ok) return unavailable()
        return done.value ? { username } : taken
      },
    },
    {
      name: 'read_person',
      kind: 'read',
      right: RIGHT,
      description:
        'Find someone by their exact username, and read what they are to the person: a contact, someone who asks to be one or was asked, or someone blocked. There is no list of the people of this Wica.',
      input: object({ person: PERSON }, ['person']),
      async run(call, input) {
        const it = await named(call, input.person)
        if (it instanceof Refusal) return it
        const { found, between } = it
        const shown = await views([found.id])
        const person = shown?.get(found.id)
        if (person === undefined) return unavailable()
        const { contact, asked, asks, blocked } = between
        // Whether they have Wica open is for those they know.
        const { here: _here, ...rest } = person
        return {
          ...(contact ? person : rest),
          contact,
          asked,
          asks: asks && !blocked,
          blocked,
        } satisfies PersonPageView
      },
    },
    {
      name: 'list_contacts',
      kind: 'read',
      right: RIGHT,
      description:
        'List the contacts of the person, those they asked to be one, those who ask them, and those they blocked.',
      input: NOTHING,
      async run({ person }) {
        const circle = await store.circle(person)
        if (!circle.ok) return unavailable()
        const { contacts, asked, asks, blocked } = circle.value
        const shown = await views([...new Set([...contacts, ...asked, ...asks, ...blocked])])
        if (shown === null) return unavailable()
        const of = (ids: readonly string[], known: boolean) =>
          ids.flatMap((id) => {
            const { here, ...rest } = shown.get(id) ?? { id: null }
            return rest.id === null ? [] : [known && here ? { ...rest, here } : rest]
          }) as readonly PersonView[]
        return {
          contacts: of(contacts, true),
          asked: of(asked, false),
          asks: of(
            asks.filter((id) => !blocked.includes(id)),
            false,
          ),
          blocked: of(blocked, false),
        } satisfies ContactsView
      },
    },
    change(
      'ask_contact',
      'Ask someone to be a contact of the person, by their exact username. Once they accept, each shares with the other in one click. Nothing is shared by asking.',
      (who) => `Ask ${who} to be your contact.`,
      async ({ person }, { found, between }) => {
        if (between.blocked)
          return new Refusal('InvalidRequest', 'You blocked them. Unblock them first.')
        if (between.contact) return null
        // They ask too, or did: both want it.
        const met = await accepted(person, found.id)
        if (met === null) return unavailable()
        if (met) return null
        return asking(options, person, found.id)
      },
    ),
    change(
      'accept_contact',
      'Accept someone who asks to be a contact of the person. What they promised to share opens then.',
      (who) => `Accept ${who} as your contact.`,
      async ({ person }, { found }) => {
        const met = await accepted(person, found.id)
        return met === null ? unavailable() : met ? null : new Refusal('NotFound')
      },
    ),
    change(
      'refuse_contact',
      'Refuse someone who asks to be a contact of the person. They are not told.',
      (who) => `Refuse ${who} as your contact.`,
      async ({ person }, { found }) => did(await store.refuse(person, found.id, now())),
    ),
    change(
      'withdraw_contact_request',
      'Take back the request of the person to someone who did not accept it yet.',
      (who) => `Take back your request to ${who}.`,
      async ({ person }, { found }) => did(await store.withdraw(person, found.id)),
    ),
    change(
      'remove_contact',
      'Remove someone from the contacts of the person. What they share with each other stays, until take_access.',
      (who) => `Remove ${who} from your contacts. What you share with each other stays.`,
      async ({ person }, { found }) => did(await store.remove(person, found.id)),
    ),
    change(
      'block_person',
      'Block someone: they can no longer ask, share or write to the person or their Wicamarades. Each loses what the other shared with them, and they lose whatever they have of the person, whoever gave it, with the links they made and what they gave of it. They are not told.',
      (who) =>
        `Block ${who}. Each of you loses what the other shared, and they lose all they have of yours, whoever gave it. They are not told.`,
      async ({ person }, { found }) => {
        const blocked = await store.block(person, found.id, now())
        if (!blocked.ok) return unavailable()
        return (await options.part(person, found.id)).ok ? null : unavailable()
      },
    ),
    change(
      'unblock_person',
      'Unblock someone. They can ask to be a contact again. Nothing shared with them before comes back, except what an organization they are in, or everyone on this Wica, has.',
      (who) =>
        `Unblock ${who}. What was shared with them stays ended, except what everyone in an organization they are in, or on this Wica, has.`,
      async ({ person }, { found }) => did(await store.unblock(person, found.id)),
    ),
  ]
  return {
    services,
    knows: {
      async find(person, username) {
        const it = await named({ person }, username)
        return it instanceof Refusal ? it : it.found.id
      },
      between: store.between,
      async ask(person, otherId, share) {
        const met = await accepted(person, otherId)
        if (met === null) return unavailable()
        return met ? 'met' : ((await asking(options, person, otherId, share)) ?? 'asked')
      },
      views,
    },
  }
}

/** Sends a request, with what opens once it is accepted, when the person has not sent too many. */
async function asking(
  { store, tries, now }: Pick<ContactServicesOptions, 'store' | 'tries' | 'now'>,
  from: string,
  to: string,
  share?: RequestShare,
): Promise<Refusal | null> {
  const between = await store.between(from, to)
  if (!between.ok) return unavailable()
  if (!between.value.asked) {
    const wait = await tries.take(`contact-requests:${from}`, ASKS, now())
    if (!wait.ok) return unavailable()
    if (wait.value !== null) return new Refusal('TooManyTries', TOO_MANY)
  }
  const at = now()
  const asked = await store.ask(from, to, at, new Date(at.getTime() - REFUSED_MS), share)
  return asked.ok ? null : unavailable()
}
