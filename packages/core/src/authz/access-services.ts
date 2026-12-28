// Sharing as services (ADR 0082): who a thing is shared with and how far, and what others share with
// the person. A thing is a Wicamarade, a channel, a machine, a Connector, a skill, an access to
// models or a folder of a shelf. Sharing is a permission, so an agent reads it and only proposes a
// change.

import type { OrgStore, Visibility } from '../orgs/port.ts'
import type { PeopleStore, Principal } from '../auth/port.ts'
import { ok, type Result } from '../result.ts'
import {
  idOf,
  type Input,
  isRecord,
  object,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
} from '../services/port.ts'
import {
  type Access,
  ACCESS_LEVELS,
  type AccessLevel,
  type AccessStore,
  type AccessTo,
  type Action,
  asPerson,
  type Resource,
  SHARED_KINDS,
  type SharedKind,
} from './port.ts'
import type { Rights } from './rights.ts'
import { endWhatNoLongerHolds, managesBy, roleNow } from './shared-further.ts'

/** A thing that can be shared, as it is now. */
export type SharedThing = {
  readonly name: string
  readonly resource: Extract<Resource, { readonly placement: unknown }>
  /** The room of a folder. */
  readonly room?: string
}

export type AccessServicesOptions = {
  readonly rights: Rights
  readonly access: AccessStore
  readonly orgs: Pick<OrgStore, 'viewer' | 'organizations' | 'lastingRole'>
  readonly people: Pick<PeopleStore, 'get' | 'isGuest'>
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
}

/** What each kind is called where a person reads what a change would do. */
const WORDS: Readonly<Record<SharedKind, string>> = {
  agent: 'the Wicamarade',
  channel: 'the channel',
  machine: 'the machine',
  connector: 'the service',
  skill: 'the skill',
  model: 'the access to models',
  folder: 'the folder',
}

/** What each level lets someone do, for a room and for any other thing. */
const LEVEL_WORDS: Readonly<Record<AccessLevel, readonly [room: string, thing: string]>> = {
  see: ['read it', 'see it'],
  use: ['read it and talk to it', 'see it and use it'],
  manage: [
    'read it, talk to it and settle everything about it, with who else has it',
    'see it, use it and settle everything about it, with who else has it',
  ],
}

const unavailable = () => new Refusal('StorageUnavailable')

const THING = {
  type: 'object',
  description:
    'What is shared: its kind and its id. An `agent` is a Wicamarade, shared whole; a `model` is an access to models, by the id list_what_to_give shows.',
  properties: { kind: { type: 'string', enum: [...SHARED_KINDS] }, id: { type: 'string' } },
  required: ['kind', 'id'],
  additionalProperties: false,
} as const
const WITH = {
  type: 'object',
  description:
    'With whom: a person or an organization by its id, or everyone who has an account on this Wica.',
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

/** Whether the call only gives up what is shared with its own caller, who then needs no right. */
const leaves = ({ principal }: ServiceCall, to: AccessTo) =>
  to.kind === 'person' && to.personId === principal.personId

const same = (a: AccessTo, b: AccessTo) => {
  const [one, other] = [toView(a), toView(b)]
  return one.kind === other.kind && one.id === other.id
}

const accessView = ({ to, level, givenBy, givenAt }: Access) => ({
  with: toView(to),
  level,
  by: givenBy,
  since: givenAt.toISOString(),
})

export function accessServices(options: AccessServicesOptions): readonly Service[] {
  const { rights, access, orgs, people, now } = options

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
  async function nameOf(to: AccessTo): Promise<string | Refusal> {
    if (to.kind === 'everyone') return 'everyone who has an account on this Wica'
    if (to.kind === 'person') {
      const found = await people.get(to.personId)
      if (!found.ok) return unavailable()
      return found.value === null
        ? new Refusal('UnknownPerson')
        : quoted(found.value.name || 'Someone')
    }
    const all = await orgs.organizations()
    if (!all.ok) return unavailable()
    const found = all.value.find(({ id }) => id === to.organizationId)
    return found === undefined
      ? new Refusal('UnknownOrganization')
      : `everyone in ${quoted(found.name)}`
  }

  /** Why the thing cannot be shared so; `null` when it can. */
  async function unshareable(
    call: ServiceCall,
    { kind, thing }: Named,
    to: AccessTo,
    level: AccessLevel,
  ): Promise<Refusal | null> {
    const { owner } = thing.resource.placement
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

  /** A change of access a call asks for, once its caller may make it. */
  async function giving(call: ServiceCall, input: Input) {
    const to = readTo(input.with)
    const { level } = input
    const found = await shareable(call, input)
    if (found instanceof Refusal) return found
    if (to === null || !isLevel(level)) return new Refusal('InvalidRequest')
    return (await unshareable(call, found, to, level)) ?? { ...found, to, level }
  }
  async function taking(call: ServiceCall, input: Input) {
    const to = readTo(input.with)
    const { by } = input
    const found = await (to !== null && leaves(call, to) ? named : shareable)(call, input)
    if (found instanceof Refusal) return found
    if (to === null || (by !== undefined && typeof by !== 'string'))
      return new Refusal('InvalidRequest')
    return { ...found, to, by }
  }

  /** Takes back what nobody who may share the thing stands behind any more. */
  const settle = async ({ kind, id }: Named): Promise<Refusal | null> =>
    (await endWhatNoLongerHolds({ access, orgs }, kind, id)).ok ? null : unavailable()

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

  return [
    {
      name: 'read_access',
      kind: 'read',
      right: async (call, input) => {
        const found = await shareable(call, input)
        return found instanceof Refusal ? found : null
      },
      description:
        'Read who a thing is shared with, how far, and who shared it: `see` is to read or see it, `use` is to talk to it or use it too, `manage` is to settle everything about it too.',
      input: object({ thing: THING }, ['thing']),
      async run(call, input) {
        const found = await shareable(call, input)
        if (found instanceof Refusal) return found
        const given = await access.of(found.kind, found.id)
        return given.ok
          ? { name: found.thing.name, access: given.value.map(accessView) }
          : unavailable()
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
        const viewer = await orgs.viewer(person)
        if (!viewer.ok) return unavailable()
        const reaching = await access.sharedWith({
          personId: person,
          organizationIds: [...viewer.value.organizations.keys()],
        })
        if (!reaching.ok) return unavailable()
        const widest = new Map<string, { kind: SharedKind; id: string; level: AccessLevel }>()
        for (const { kind, id, level } of reaching.value) {
          const key = `${kind}/${id}`
          const kept = widest.get(key)
          if (kept && ACCESS_LEVELS.indexOf(kept.level) >= ACCESS_LEVELS.indexOf(level)) continue
          widest.set(key, { kind, id, level })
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
        'Share a thing with a person, an organization or everyone on this Wica, or change how far it is shared with them.',
      input: object(
        {
          thing: THING,
          with: WITH,
          level: { type: 'string', enum: [...ACCESS_LEVELS] },
        },
        ['thing', 'with', 'level'],
      ),
      async says(call, input) {
        const change = await giving(call, input)
        if (change instanceof Refusal) return change
        const { kind, thing, to, level } = change
        const who = await nameOf(to)
        if (who instanceof Refusal) return who
        const does = LEVEL_WORDS[level][kind === 'agent' || kind === 'channel' ? 0 : 1]
        const whole =
          kind === 'agent'
            ? ' It is shared whole, with its old conversations, what it knows and the personal notes all the Wicamarades of its owner read.'
            : ''
        return `Share ${WORDS[kind]} ${quoted(thing.name)} with ${who}, who can then ${does}.${whole}`
      },
      async run(call, input) {
        const change = await giving(call, input)
        if (change instanceof Refusal) return change
        const { kind, id, thing, to, level } = change
        const from = await fromAccess(call, change)
        if (from instanceof Refusal) return from
        const given = await access.give(
          kind,
          id,
          {
            to,
            level,
            givenBy: call.person,
            givenAt: now(),
            ...(from ? { fromAccess: true as const } : {}),
          },
          thing.room,
        )
        if (!given.ok)
          return given.failure._tag === 'NotFound' ? new Refusal('NotFound') : unavailable()
        // What the caller acts with may have ended since it was asked.
        const holds = (await options.stillHolds?.(call.principal)) ?? ok(true)
        const may = await stillShares(call, change)
        if (!holds.ok || !holds.value || may !== true) await access.take(kind, id, to, call.person)
        const left = await settle(change)
        await options.changed(kind, id)
        if (!holds.ok || may === null) return unavailable()
        if (!holds.value) return new Refusal('Unauthenticated')
        if (left) return left
        const kept = await access.of(kind, id)
        if (!kept.ok) return unavailable()
        return kept.value.some((it) => same(it.to, to) && it.givenBy === call.person)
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
        'Stop sharing a thing with a person, an organization or everyone, at once, and with those they shared it with. Several people may have shared it with the same ones: give `by`, the id of one of them from read_access, to take back what that one gave and leave the rest. The person also uses it to leave what someone shares with them.',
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
        const who = leaves(call, to) ? 'you' : await nameOf(to)
        if (who instanceof Refusal) return who
        if (by !== undefined) {
          const giver = by === call.person ? 'you' : await nameOf({ kind: 'person', personId: by })
          if (giver instanceof Refusal) return giver
          return `Take back what ${giver} gave ${who} of ${WORDS[kind]} ${quoted(thing.name)}, and what others got from it. What someone else gave ${who} stays.`
        }
        return `Stop sharing ${WORDS[kind]} ${quoted(thing.name)} with ${who}, and with whoever got it from ${leaves(call, to) ? 'you' : 'them'}.`
      },
      async run(call, input) {
        const change = await taking(call, input)
        if (change instanceof Refusal) return change
        const { kind, id, to, by } = change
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
