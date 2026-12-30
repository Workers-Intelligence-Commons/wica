// Sharing as services (ADR 0082): who a thing is shared with and how far, and what others share with
// the person. A thing is a Wicamarade, a channel, a machine, a Connector, a skill, an access to
// models or a folder of a shelf. Sharing is a permission, so an agent reads it and only proposes a
// change.

import { type Say } from '../texts/port.ts'
import type { OrgStore, Visibility } from '../orgs/port.ts'
import type { PeopleStore, Principal } from '../auth/port.ts'
import { ok, type Result } from '../result.ts'
import {
  chosenBy,
  idOf,
  type Input,
  isRecord,
  object,
  type Phrase,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
} from '../services/port.ts'
import { type ReachView, sharingWords } from '@workers-intelligence-commons/wica-client/api'
import type { Knowing } from '../contacts/port.ts'
import { type Bank, type BankStore, PAID_BY, paidWords } from '../banks/port.ts'
import { type LinkStore, linkView } from '../links/port.ts'
import {
  type Access,
  ACCESS_LEVELS,
  type AccessLevel,
  type AccessStore,
  type AccessTo,
  type Action,
  asPerson,
  isLinked,
  isPaid,
  levelFor,
  SHARED_KINDS,
  type SharedKind,
  type SharedThing,
  wider,
} from './port.ts'
import type { Rights } from './rights.ts'
import { endWhatNoLongerHolds, managesBy, roleNow } from './shared-further.ts'

/** The person who reads the sentence. */
const you: Phrase = (say) => say('agreements', 'you')

export type AccessServicesOptions = {
  readonly rights: Rights
  readonly access: AccessStore
  readonly orgs: Pick<OrgStore, 'viewer' | 'organizations' | 'lastingRole'>
  readonly people: Pick<PeopleStore, 'get' | 'isGuest'>
  /** How the person of the call finds someone, and what they are to each other (ADR 0085). */
  readonly knows: Knowing
  readonly links: Pick<LinkStore, 'of' | 'close' | 'madeFromAccess' | 'remove'>
  /** The banks, one of which may pay for what is asked of a room (ADR 0089). */
  readonly banks: Pick<BankStore, 'get'>
  /** What a Wicamarade can reach; `null` for a channel, whose Wicamarades each reach their own. */
  readonly reachOf: (id: string) => Promise<Result<ReachView | null, { readonly _tag: string }>>
  /** The thing of this kind and identifier; `null` when there is none that can be shared. */
  readonly thingOf: (
    kind: SharedKind,
    id: string,
  ) => Promise<Result<SharedThing | null, { readonly _tag: string }>>
  /** Called once who a thing is shared with changed, so that it holds at once. */
  readonly changed: (kind: SharedKind, id: string) => Promise<void>
  /** Whether what a caller acts with still holds; absent, it always does. */
  readonly stillHolds?: (
    principal: Principal,
  ) => Promise<Result<boolean, { readonly _tag: string }>>
  readonly now: () => Date
}

const SEE: Readonly<Record<SharedKind, Action>> = {
  agent: 'conversation.see',
  channel: 'conversation.see',
  machine: 'machine.see',
  connector: 'connector.see',
  skill: 'skill.see',
  model: 'model.see',
  folder: 'folder.see',
  bank: 'bank.see',
}

/** What each kind is called where a person reads what a change would do. */
const thingWords = (say: Say, kind: SharedKind) => say('agreements', kind)

/** What each level lets someone do with a thing that is not a room. */
const LEVEL_WORDS: Readonly<Record<AccessLevel, (say: Say, feminine: boolean) => string>> = {
  see: (say, feminine) => say('agreements', feminine ? 'seeHer' : 'seeIt'),
  use: (say, feminine) => say('agreements', feminine ? 'useHer' : 'useIt'),
  manage: (say, feminine) => say('agreements', feminine ? 'manageHer' : 'manageIt'),
}
/** The things whose name is feminine in a language that has genders, such as French. */
const FEMININE: ReadonlySet<SharedKind> = new Set(['machine', 'skill'])

/** A name that reads the same in every language. */
const quotedAs =
  (name: string): Phrase =>
  () =>
    quoted(name)

const unavailable = () => new Refusal('StorageUnavailable')
const NOBODY = 'Nobody here has this username. Check it with them: it must be exact.'

/** A bank is money of its owner, who alone settles anything about it. */
const ONLY_TO_SPEND = 'A bank is shared with people one by one or by a link, to `use`.'

/** Said of someone apart from the owner, which it does not say. */
const NOT_WITH_THEM = "You can't share this with them. Ask its owner."

const THING = {
  type: 'object',
  description:
    'What is shared: its kind and its id. An `agent` is a Wicamarade, shared whole; a `model` is an access to models, by the id list_what_to_give shows; a `bank` is credit on a key of the person, by the id list_banks shows, shared at the level `use`.',
  properties: { kind: { type: 'string', enum: [...SHARED_KINDS] }, id: { type: 'string' } },
  required: ['kind', 'id'],
  additionalProperties: false,
} as const
const WITH = {
  type: 'object',
  description:
    'With whom: a person by their exact username, such as `@sam`, or by their id; an organization by its id; or everyone who has an account on this Wica.',
  properties: {
    kind: { type: 'string', enum: ['person', 'organization', 'everyone'] },
    id: { type: 'string' },
  },
  required: ['kind'],
  additionalProperties: false,
} as const

function readTo(value: unknown): AccessTo | null {
  if (!isRecord(value)) return null
  if (value.kind === 'everyone') return { kind: 'everyone' }
  if (typeof value.id !== 'string' || value.id === '') return null
  return value.kind === 'person'
    ? { kind: 'person', personId: value.id }
    : value.kind === 'organization'
      ? { kind: 'organization', organizationId: value.id }
      : null
}

const toView = (to: AccessTo) =>
  to.kind === 'person'
    ? { kind: to.kind, id: to.personId }
    : to.kind === 'organization'
      ? { kind: to.kind, id: to.organizationId }
      : { kind: to.kind }

const isKind = (value: unknown): value is SharedKind =>
  (SHARED_KINDS as readonly unknown[]).includes(value)
const isLevel = (value: unknown): value is AccessLevel =>
  (ACCESS_LEVELS as readonly unknown[]).includes(value)

type Named = { readonly kind: SharedKind; readonly id: string; readonly thing: SharedThing }

/** The name of a thing, with who may have chosen it. */
const nameOfThing = ({ kind, id, thing }: Named) => {
  const { owner } = thing.resource.placement
  return chosenBy(
    { name: thing.name },
    {
      owner: owner.kind === 'person' ? owner.personId : null,
      things: [{ kind, id, level: 'manage' }],
    },
  )
}

/** Whether the call only gives up what is shared with its own caller, who then needs no right. */
const leaves = ({ principal }: ServiceCall, to: AccessTo) =>
  to.kind === 'person' && to.personId === principal.personId

const same = (a: AccessTo, b: AccessTo) => {
  const [one, other] = [toView(a), toView(b)]
  return one.kind === other.kind && one.id === other.id
}

const accessView = ({ to, level, givenBy, givenAt, link, paidBy }: Access) => ({
  with: toView(to),
  level,
  by: givenBy,
  since: givenAt.toISOString(),
  ...(link === undefined ? {} : { link }),
  ...(paidBy === undefined ? {} : { bank: paidBy.bankId }),
})

/** Whether a call names someone by their username, which starts with `@`. */
const byUsername = (value: unknown): value is { readonly kind: 'person'; readonly id: string } =>
  isRecord(value) &&
  value.kind === 'person' &&
  typeof value.id === 'string' &&
  value.id.startsWith('@')

/** What the services about one shared thing begin with: finding it, and whether it may be shared. */
export function sharing(options: AccessServicesOptions) {
  const { rights, access, links, orgs, people } = options

  /** Whether the owner of the thing and the person are apart: they then have it from nobody (ADR 0085). */
  async function keptFrom({ thing }: Named, to: AccessTo): Promise<boolean | null> {
    const { owner } = thing.resource.placement
    if (owner.kind !== 'person' || to.kind !== 'person') return false
    const between = await options.knows.between(owner.personId, to.personId)
    return between.ok ? between.value.blocked || between.value.blocks : null
  }

  /** With whom, by the identifiers Wica keeps, once the person of the call may find them. */
  async function whom({ person }: ServiceCall, value: unknown): Promise<AccessTo | Refusal> {
    if (byUsername(value)) {
      const id = await options.knows.find(person, value.id)
      return id instanceof Refusal ? id : { kind: 'person', personId: id }
    }
    return readTo(value) ?? new Refusal('InvalidRequest')
  }

  /** Whether the two are in an organization together. */
  async function together(one: string, other: string): Promise<boolean | null> {
    const [a, b] = await Promise.all([orgs.viewer(one), orgs.viewer(other)])
    if (!a.ok || !b.ok) return null
    return [...a.value.organizations.keys()].some((id) => b.value.organizations.has(id))
  }

  /**
   * How a share reaches someone: at once for whoever the person knows, and with a request to
   * anyone else, so that nobody receives what they did not accept (ADR 0085).
   */
  async function reaches(
    { person }: ServiceCall,
    { kind, id }: Named,
    to: AccessTo,
  ): Promise<'now' | 'request' | Refusal> {
    if (to.kind !== 'person') return 'now'
    const [between, given, near] = await Promise.all([
      options.knows.between(person, to.personId),
      access.of(kind, id),
      together(person, to.personId),
    ])
    if (!between.ok || !given.ok || near === null) return unavailable()
    if (between.value.blocked)
      return new Refusal('InvalidRequest', 'You blocked them. Unblock them first.')
    if (between.value.blocks) return new Refusal('UnknownPerson', NOBODY)
    if (between.value.contact || near || given.value.some((it) => same(it.to, to))) return 'now'
    const guest = await people.isGuest(to.personId)
    if (!guest.ok) return unavailable()
    if (guest.value)
      return new Refusal('InvalidRequest', 'Someone without an account comes only by a link.')
    return isLinked(kind)
      ? 'request'
      : new Refusal(
          'InvalidRequest',
          'They are not a contact of yours yet. Ask them first, then share it once they accept.',
        )
  }

  /** The thing a call names, once its caller sees it: any other one looks unknown. */
  async function named(call: ServiceCall, input: Input): Promise<Named | Refusal> {
    const { thing: asked } = input
    if (!isRecord(asked) || !isKind(asked.kind)) return new Refusal('InvalidRequest')
    const { kind } = asked
    const id = idOf(asked.id)
    const found = await options.thingOf(kind, id)
    if (!found.ok) return unavailable()
    if (found.value === null) return new Refusal('NotFound')
    const sees = await rights.may(call.principal, SEE[kind], found.value.resource)
    if (sees === null) return unavailable()
    return sees ? { kind, id, thing: found.value } : new Refusal('NotFound')
  }

  /** The same, once its caller may say who it is shared with. */
  async function shareable(call: ServiceCall, input: Input): Promise<Named | Refusal> {
    const found = await named(call, input)
    if (found instanceof Refusal) return found
    return (await rights.deny(call.principal, 'access.manage', found.thing.resource)) ?? found
  }

  /** How those a thing is shared with are called. */
  async function nameOf(to: AccessTo): Promise<Phrase | Refusal> {
    if (to.kind === 'everyone') return (say) => say('agreements', 'everyoneHere')
    if (to.kind === 'person') {
      const [found, seen] = await Promise.all([
        people.get(to.personId),
        options.knows.views([to.personId]),
      ])
      if (!found.ok || seen === null) return unavailable()
      const username = seen.get(to.personId)?.username
      if (username != null) return () => `@${username}`
      return found.value === null
        ? new Refusal('UnknownPerson')
        : quotedAs(found.value.name || 'Someone')
    }
    const all = await orgs.organizations()
    if (!all.ok) return unavailable()
    const found = all.value.find(({ id }) => id === to.organizationId)
    return found === undefined
      ? new Refusal('UnknownOrganization')
      : (say) => say('agreements', 'everyoneIn', { name: quoted(found.name) })
  }

  /** Why the thing cannot be shared so; `null` when it can. */
  async function unshareable(
    call: ServiceCall,
    { kind, thing }: Named,
    to: AccessTo,
    level: AccessLevel,
  ): Promise<Refusal | null> {
    const { owner } = thing.resource.placement
    if (kind === 'bank' && (to.kind !== 'person' || level !== 'use'))
      return new Refusal('InvalidRequest', ONLY_TO_SPEND)
    if (to.kind === 'person') {
      if (owner.kind === 'person' && owner.personId === to.personId)
        return new Refusal('InvalidRequest', 'It is theirs already.')
      if (to.personId === call.person)
        return new Refusal('InvalidRequest', 'Nobody gives themself an access.')
      const found = await people.get(to.personId)
      if (!found.ok) return unavailable()
      if (found.value === null) return new Refusal('UnknownPerson')
      if (found.value.deactivatedAt != null) return new Refusal('PersonDeactivated')
      const guest = await people.isGuest(to.personId)
      if (!guest.ok) return unavailable()
      if (guest.value && (level === 'manage' || (kind !== 'agent' && kind !== 'channel')))
        return new Refusal(
          'InvalidRequest',
          'Someone without an account only reads a Wicamarade or a channel, or talks there.',
        )
      return null
    }
    // Sharing with many is placing, whose one rule says who may at each level (ADR 0040).
    const visibility: Visibility =
      to.kind === 'everyone'
        ? { level: 'instance' }
        : { level: 'organization', organizationId: to.organizationId }
    const { kind: placed, id } = thing.resource
    // Whoever manages the thing for its owner places it as themself.
    const own = { kind: 'person', personId: call.person } as const
    const by = owner.kind === 'person' ? own : owner
    return rights.placementRefusal(call.principal, placed, id, { owner: by, visibility })
  }

  /**
   * The bank that pays for what is asked of a room: one of the person's own, on a room of theirs
   * that they pay. `undefined` when the call says nothing of it, and `null` for the person's key.
   */
  async function paying(
    call: ServiceCall,
    { kind, thing }: Named,
    asked: unknown,
  ): Promise<Bank | null | undefined | Refusal> {
    if (asked === undefined || asked === null) return asked
    const { placement, madeFor } = thing.resource
    const own = placement.owner.kind === 'person' && placement.owner.personId === call.person
    if (typeof asked !== 'string' || !isPaid(kind))
      return new Refusal('InvalidRequest', 'A bank pays for a Wicamarade or a channel.')
    if (!own || madeFor !== undefined)
      return new Refusal(
        'InvalidRequest',
        'Only a Wicamarade or a channel of the person, that no organization pays for, can be paid by a bank of theirs.',
      )
    const found = await options.banks.get(asked)
    if (!found.ok) return unavailable()
    return found.value === null || found.value.personId !== call.person
      ? new Refusal('UnknownBank', 'The person has no such bank.')
      : found.value
  }

  /** A change of access a call asks for, once its caller may make it. */
  async function giving(call: ServiceCall, input: Input) {
    const { level } = input
    const found = await shareable(call, input)
    if (found instanceof Refusal) return found
    if (!isLevel(level)) return new Refusal('InvalidRequest')
    const to = await whom(call, input.with)
    if (to instanceof Refusal) return to
    const refused = await unshareable(call, found, to, level)
    if (refused) return refused
    const way = await reaches(call, found, to)
    if (way instanceof Refusal) return way
    const kept = await keptFrom(found, to)
    if (kept === null) return unavailable()
    if (kept) return new Refusal('Forbidden', NOT_WITH_THEM)
    const bank = await paying(call, found, input.bank)
    return bank instanceof Refusal ? bank : { ...found, to, level, way, bank }
  }
  async function taking(call: ServiceCall, input: Input) {
    const { by } = input
    // Whoever the person knows is found first, so that leaving what is shared needs no right.
    const mine = readTo(input.with)
    const found = await (mine !== null && leaves(call, mine) ? named : shareable)(call, input)
    if (found instanceof Refusal) return found
    const to = await whom(call, input.with)
    if (to instanceof Refusal) return to
    if (by !== undefined && typeof by !== 'string') return new Refusal('InvalidRequest')
    return { ...found, to, by }
  }

  /** Takes back what nobody who may share the thing stands behind any more. */
  const settle = async ({ kind, id }: Named): Promise<Refusal | null> =>
    (await endWhatNoLongerHolds({ access, links, orgs }, kind, id)).ok ? null : unavailable()

  /**
   * Whether the caller shares the thing from an access of theirs rather than for its owner. A place
   * in an organization that ends by itself lets them manage the thing, never share it further:
   * nothing would tell Wica to take that back at its end.
   */
  async function fromAccess(call: ServiceCall, { kind, id, thing }: Named) {
    const { kind: placed, id: placedId, placement } = thing.resource
    const own = { owner: placement.owner, visibility: { level: 'private' } } as const
    const author = asPerson(call.person)
    const forOwner = await rights.may(author, 'resource.place', {
      kind: placed,
      id: placedId,
      placement: own,
    })
    if (forOwner === null) return unavailable()
    if (forOwner) return false
    const given = await access.of(kind, id)
    if (!given.ok) return unavailable()
    const lasts = await managesBy(given.value, call.person, async (personId, organizationId) => {
      const [current, lasting] = await Promise.all([
        roleNow(orgs)(personId, organizationId),
        orgs.lastingRole(organizationId, personId),
      ])
      // A temporary role over a lasting one may also be the lower of the two.
      return current.ok && (current.value === null || current.value === 'viewer')
        ? current
        : lasting
    })
    if (!lasts.ok) return unavailable()
    return lasts.value
      ? true
      : new Refusal(
          'Forbidden',
          'Your place in the organization this is shared with ends by itself, so you cannot share it further.',
        )
  }

  /** Whether the author of a change just written may still make it. */
  async function stillShares(call: ServiceCall, { kind, id }: Named): Promise<boolean | null> {
    const found = await options.thingOf(kind, id)
    if (!found.ok) return null
    return found.value === null
      ? false
      : rights.may(asPerson(call.person), 'access.manage', found.value.resource)
  }

  return { shareable, nameOf, giving, taking, paying, settle, fromAccess, stillShares, keptFrom }
}

export function accessServices(options: AccessServicesOptions): readonly Service[] {
  const { rights, access, orgs, now, knows } = options
  const { shareable, nameOf, giving, taking, settle, fromAccess, stillShares, keptFrom } =
    sharing(options)

  return [
    {
      name: 'read_access',
      kind: 'read',
      right: async (call, input) => {
        const found = await shareable(call, input)
        return found instanceof Refusal ? found : null
      },
      description:
        'Read who a thing is shared with, how far, and who shared it, with the open links of a Wicamarade or a channel: `see` is to read or see it, `use` is to talk to it or use it too, `manage` is to settle everything about it too.',
      input: object({ thing: THING }, ['thing']),
      async run(call, input) {
        const found = await shareable(call, input)
        if (found instanceof Refusal) return found
        const linked = isLinked(found.kind)
        const [given, open, reach] = await Promise.all([
          access.of(found.kind, found.id),
          linked ? options.links.of([found.id]) : ok([]),
          linked ? options.reachOf(found.id) : ok(null),
        ])
        if (!given.ok || !open.ok || !reach.ok) return unavailable()
        const seen = await knows.views([
          ...new Set(
            given.value.flatMap(({ to, givenBy }) => [
              ...(to.kind === 'person' ? [to.personId] : []),
              ...(givenBy === null ? [] : [givenBy]),
            ]),
          ),
        ])
        if (seen === null) return unavailable()
        return {
          ...nameOfThing(found),
          access: given.value.map(accessView),
          people: [...seen.values()],
          links: open.value.map((link) =>
            linkView(link, given.value.filter((it) => it.link === link.id).length),
          ),
          reach: reach.value,
        }
      },
    },
    {
      name: 'list_shared_with_me',
      kind: 'read',
      right: 'conversation.see',
      description:
        'List what others share with the person: Wicamarades, channels, machines, services, skills, accesses to models and folders, each with how far it is shared.',
      input: object({}),
      async run({ principal, person }) {
        const [viewer, guest] = [await orgs.viewer(person), await options.people.isGuest(person)]
        if (!viewer.ok || !guest.ok) return unavailable()
        const { organizations } = viewer.value
        const reaching = await access.sharedWith({
          personId: person,
          organizationIds: [...organizations.keys()],
        })
        if (!reaching.ok) return unavailable()
        const widest = new Map<string, { kind: SharedKind; id: string; level: AccessLevel }>()
        for (const { kind, id, ...given } of reaching.value) {
          const key = `${kind}/${id}`
          const level = wider(
            widest.get(key)?.level ?? null,
            levelFor({ guest: guest.value, organizations }, given),
          )
          if (level !== null) widest.set(key, { kind, id, level })
        }
        const things = []
        for (const { kind, id, level } of widest.values()) {
          const found = await options.thingOf(kind, id)
          if (!found.ok) return unavailable()
          if (found.value === null) continue
          const { name, resource } = found.value
          const { owner } = resource.placement
          if (owner.kind === 'person' && owner.personId === person) continue
          const sees = await rights.may(principal, SEE[kind], resource)
          if (sees === null) return unavailable()
          if (sees)
            things.push({
              kind,
              id,
              name,
              level,
              owner:
                owner.kind === 'instance'
                  ? { kind: owner.kind }
                  : {
                      kind: owner.kind,
                      id: owner.kind === 'person' ? owner.personId : owner.organizationId,
                    },
            })
        }
        return { things }
      },
    },
    {
      name: 'give_access',
      kind: 'permission',
      right: async (call, input) => {
        const found = await giving(call, input)
        return found instanceof Refusal ? found : null
      },
      description:
        'Share a thing with a person, an organization or everyone on this Wica, or change how far it is shared with them. A Wicamarade or a channel shared with someone who is not a contact of the person asks them first, and opens once they accept.',
      input: object(
        {
          thing: THING,
          with: WITH,
          level: { type: 'string', enum: [...ACCESS_LEVELS] },
          bank: PAID_BY,
        },
        ['thing', 'with', 'level'],
      ),
      async says(call, input) {
        const change = await giving(call, input)
        if (change instanceof Refusal) return change
        const { kind, id, thing, to, level, way, bank } = change
        const called = await nameOf(to)
        if (called instanceof Refusal) return called
        const name = quoted(thing.name)
        const asks = (say: Say, who: string) =>
          way === 'request' ? [say('agreements', 'onceAccepted', { who })] : []
        if (kind !== 'bank' && isLinked(kind)) {
          const reach = await options.reachOf(id)
          if (!reach.ok) return unavailable()
          return (say, language) => {
            const who = called(say, language)
            const gives = [
              sharingWords(who, name, level, reach.value, language),
              ...paidWords(say, bank),
              ...asks(say, who),
            ].join(' ')
            return say('agreements', 'shareRoom', {
              thing: thingWords(say, kind),
              name,
              who,
              gives,
            })
          }
        }
        if (kind === 'bank')
          return (say, language) => {
            const who = called(say, language)
            return [say('agreements', 'shareBank', { name, who }), ...asks(say, who)].join(' ')
          }
        return (say, language) =>
          say('agreements', 'shareThing', {
            thing: thingWords(say, kind),
            name,
            who: called(say, language),
            does: LEVEL_WORDS[level](say, FEMININE.has(kind)),
          })
      },
      async run(call, input) {
        const change = await giving(call, input)
        if (change instanceof Refusal) return change
        const { kind, id, thing, to, level, way, bank } = change
        const from = await fromAccess(call, change)
        if (from instanceof Refusal) return from
        // What pays stays as it was when the call says nothing of it.
        const before = bank === undefined ? await access.of(kind, id) : ok([])
        if (!before.ok) return unavailable()
        const paidBy =
          bank == null
            ? before.value.find(
                (it) => same(it.to, to) && it.givenBy === call.person && it.link === undefined,
              )?.paidBy
            : { bankId: bank.id }
        if (way === 'request' && to.kind === 'person') {
          const asked = await knows.ask(call.person, to.personId, {
            roomId: id,
            level,
            ...(paidBy === undefined ? {} : { paidBy }),
          })
          if (asked instanceof Refusal) return asked
          if (asked === 'asked') return { asked: true }
        }
        const given = await access.give(
          kind,
          id,
          {
            to,
            level,
            givenBy: call.person,
            givenAt: now(),
            ...(from ? { fromAccess: true as const } : {}),
            ...(paidBy === undefined ? {} : { paidBy }),
          },
          thing.room,
        )
        if (!given.ok)
          return given.failure._tag === 'NotFound' ? new Refusal('NotFound') : unavailable()
        // What the caller acts with may have ended since it was asked.
        const holds = (await options.stillHolds?.(call.principal)) ?? ok(true)
        const [may, kept] = [await stillShares(call, change), await keptFrom(change, to)]
        if (!holds.ok || !holds.value || may !== true || kept !== false)
          await access.take(kind, id, to, call.person)
        const left = await settle(change)
        await options.changed(kind, id)
        if (!holds.ok || may === null || kept === null) return unavailable()
        if (!holds.value) return new Refusal('Unauthenticated')
        if (left) return left
        const there = await access.of(kind, id)
        if (!there.ok) return unavailable()
        return there.value.some((it) => same(it.to, to) && it.givenBy === call.person)
          ? null
          : new Refusal('Forbidden')
      },
    },
    {
      name: 'take_access',
      kind: 'permission',
      right: async (call, input) => {
        const found = await taking(call, input)
        return found instanceof Refusal ? found : null
      },
      description:
        'Stop sharing a thing with a person, an organization or everyone, at once, and with those they shared it with. Several people may have shared it with the same ones: give `by`, the id of one of them from read_access, to take back what that one gave and leave the rest. Someone taken out does not come back by a link that is open now, though another browser would let them in: only close_link keeps everyone out. The person also uses it to leave what someone shares with them.',
      input: object(
        {
          thing: THING,
          with: WITH,
          by: { type: 'string', description: 'Takes back only what this person gave.' },
        },
        ['thing', 'with'],
      ),
      async says(call, input) {
        const change = await taking(call, input)
        if (change instanceof Refusal) return change
        const { kind, thing, to, by } = change
        const mine = leaves(call, to)
        const called = mine ? you : await nameOf(to)
        if (called instanceof Refusal) return called
        const name = quoted(thing.name)
        if (by !== undefined) {
          const giver = by === call.person ? you : await nameOf({ kind: 'person', personId: by })
          if (giver instanceof Refusal) return giver
          return (say, language) => {
            const given = { giver: giver(say, language), thing: thingWords(say, kind), name }
            return mine
              ? say('agreements', 'takeBackFromYou', given)
              : say('agreements', 'takeBack', { ...given, who: called(say, language) })
          }
        }
        return (say, language) => {
          const shared = { thing: thingWords(say, kind), name }
          return mine
            ? say('agreements', 'stopSharingYou', shared)
            : say('agreements', 'stopSharing', { ...shared, who: called(say, language) })
        }
      },
      async run(call, input) {
        const change = await taking(call, input)
        if (change instanceof Refusal) return change
        const { kind, id, to, by } = change
        // Whoever leaves may come back by a link; whoever is taken out may by none that is open now.
        if (to.kind === 'person' && by === undefined && isLinked(kind) && !leaves(call, to)) {
          const open = await options.links.of([id])
          if (!open.ok) return unavailable()
          const ids = open.value.map((link) => link.id)
          if (!(await options.links.remove(ids, to.personId)).ok) return unavailable()
        }
        const taken = await access.take(kind, id, to, by)
        if (!taken.ok) return unavailable()
        const left = await settle(change)
        await options.changed(kind, id)
        if (left) return left
        return taken.value ? null : new Refusal('NotFound')
      },
    },
  ]
}
