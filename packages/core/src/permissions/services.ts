// The answers people set, as services (ADR 0084), at the five levels that hold some: the instance,
// an organization, the person, one of their agents and a program they connected. An answer is a
// permission, so an agent reads them and only proposes a change.

import { type Say } from '../texts/port.ts'
import type {
  PermissionHeld,
  PermissionLevelName,
  PermissionSource,
  PermissionsView,
  PermissionView,
} from '@workers-intelligence-commons/wica-client/api'
import type { Grants } from '../auth/port.ts'
import { type GrantedKind, grantsGive, type Rights } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import {
  chosenBy,
  flag,
  idOf,
  type Input,
  object,
  oneOf,
  type Phrase,
  type ProgramName,
  programNamed,
  quoted,
  quotedAmong,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  type Whose,
} from '../services/port.ts'
import { limitsOn, placeOf, type ThingOf } from './deciding.ts'
import {
  type Answer,
  ANSWERS,
  answerTo,
  type Decision,
  type Permission,
  type PermissionLevel,
  type PermissionStore,
  type PermissionTarget,
} from './port.ts'

/** A Connector or a machine an answer may be about. */
type Named = { readonly id: string; readonly name: string; readonly whose: Whose }
export type PermissionPlaces = {
  readonly connectors: readonly Named[]
  readonly machines: readonly Named[]
}

/** What is read of an agent an answer is set for. */
type AgentNamed = {
  readonly id: string
  readonly owner: string
  readonly title: string
  readonly organizationId: string | null
  readonly grants: Grants
}

export type PermissionServicesOptions = {
  readonly rights: Rights
  readonly store: PermissionStore
  /** Whose the service or the machine of an answer is. */
  readonly thingOf: ThingOf
  readonly orgs: Pick<OrgStore, 'organizations' | 'viewer'>
  /** A program of the person in words, such as `the key “Backup”`; `null` for one Wica lost. */
  readonly programSaid: (person: string, program: ProgramName) => Promise<Phrase | null | Refusal>
  /** The Connectors and the machines the person or the organizations may use. */
  readonly placesOf: (audience: {
    readonly personId: string | null
    readonly organizationIds: readonly string[]
  }) => Promise<Result<PermissionPlaces, { readonly _tag: string }>>
  /** Every tool Wica gives an agent or a program, which an answer may be about. */
  readonly actions: () => readonly Pick<Service, 'name' | 'kind' | 'own'>[]
  /** The agent a call names, once the caller may manage it; absent where no agent lives. */
  readonly agentOf?: (call: ServiceCall, id: unknown) => Promise<AgentNamed | Refusal>
  readonly now: () => Date
}

const LEVELS = [
  'person',
  'agent',
  'program',
  'organization',
  'instance',
] as const satisfies readonly PermissionLevelName[]

const unavailable = () => new Refusal('StorageUnavailable')

/** Where an answer is set: the level itself, those above it, and what may be named there. */
type Place = {
  readonly level: PermissionLevel
  /** The levels whose answers reach a call made there, this one included. */
  readonly chain: readonly PermissionLevel[]
  /** Whose calls it holds for, as the person reads it. */
  readonly whose: Phrase
  readonly places: PermissionPlaces
  /** Whether the caller only manages the agent for its owner. */
  readonly forOwner: boolean
}

const sameLevel = (a: PermissionLevel, b: PermissionLevel) =>
  JSON.stringify(Object.entries(a).toSorted()) === JSON.stringify(Object.entries(b).toSorted())
const sameTarget = (a: PermissionTarget, b: PermissionTarget) =>
  a.connectorId === b.connectorId && a.machineId === b.machineId && a.action === b.action

const inSight = ({ places }: Place, { connectorId, machineId }: PermissionTarget) =>
  (connectorId === undefined || places.connectors.some(({ id }) => id === connectorId)) &&
  (machineId === undefined || places.machines.some(({ id }) => id === machineId))

const askerAt = ({ level }: Place) => (level.kind === 'program' ? { program: level.program } : {})

export function permissionServices(options: PermissionServicesOptions): readonly Service[] {
  const { rights, store, orgs, agentOf } = options

  const own = (call: ServiceCall) => rights.denyOwn(call.principal, 'settings.manage')

  const organizationNamed = async (id: string) => {
    const listed = await orgs.organizations()
    if (!listed.ok) return unavailable()
    const found = listed.value.find((it) => it.id === id)
    return found === undefined
      ? new Refusal('UnknownOrganization')
      : { name: found.name, said: quotedAmong(found, listed.value) }
  }

  const placesOf = async (personId: string | null, organizationId: string | null) => {
    let organizationIds = organizationId === null ? [] : [organizationId]
    if (personId !== null) {
      const viewer = await orgs.viewer(personId)
      if (!viewer.ok) return unavailable()
      organizationIds = [...viewer.value.organizations.keys()]
    }
    const found = await options.placesOf({ personId, organizationIds })
    return found.ok ? found.value : unavailable()
  }

  /** Who may read or change the answers of the level the input names, or the refusal. */
  const denied = async (
    call: ServiceCall,
    input: Input,
    change: boolean,
  ): Promise<Refusal | null> => {
    const { level = 'person' } = input
    const id = idOf(input.id)
    if ((level === 'person' || level === 'instance') && input.id !== undefined)
      return new Refusal('InvalidRequest', `The level ${level} takes no id.`)
    switch (level) {
      case 'instance':
        return rights.deny(call.principal, 'instance.administer', { kind: 'instance' })
      case 'organization':
        return rights.deny(
          call.principal,
          change ? 'organization.administer' : 'organization.see',
          { kind: 'organization', id },
        )
      case 'person':
      case 'program':
        return own(call)
      case 'agent': {
        if (!agentOf) return new Refusal('UnknownConversation')
        const agent = await agentOf(call, input.id)
        return agent instanceof Refusal ? agent : null
      }
      default:
        return new Refusal('InvalidRequest', 'Unknown level.')
    }
  }

  /** The level the input names, once the caller may read or change it. */
  const at = async (call: ServiceCall, input: Input, change: boolean): Promise<Place | Refusal> => {
    const refusal = await denied(call, input, change)
    if (refusal) return refusal
    const { person } = call
    const level = (input.level ?? 'person') as PermissionLevelName
    const id = idOf(input.id)
    const instance: PermissionLevel = { kind: 'instance' }
    const base = { forOwner: false }
    switch (level) {
      case 'instance': {
        const places = await placesOf(null, null)
        return places instanceof Refusal
          ? places
          : {
              ...base,
              level: instance,
              chain: [instance],
              whose: (say) => say('agreements', 'wholeWica'),
              places,
            }
      }
      case 'organization': {
        const [found, places] = await Promise.all([organizationNamed(id), placesOf(null, id)])
        if (found instanceof Refusal) return found
        if (places instanceof Refusal) return places
        const here: PermissionLevel = { kind: 'organization', organizationId: id }
        return {
          ...base,
          level: here,
          chain: [instance, here],
          whose: (say) => say('agreements', 'everyoneIn', { name: found.said }),
          places,
        }
      }
      case 'person': {
        const places = await placesOf(person, null)
        const here: PermissionLevel = { kind: 'person', personId: person }
        return places instanceof Refusal
          ? places
          : {
              ...base,
              level: here,
              chain: [instance, here],
              whose: (say) => say('agreements', 'allYours'),
              places,
            }
      }
      case 'program': {
        const program = programNamed(id)
        const said = await options.programSaid(person, program)
        if (said instanceof Refusal) return said
        if (said === null || program.kind === 'unknown')
          return new Refusal('NotFound', 'The person has no such program.')
        const places = await placesOf(person, null)
        const here: PermissionLevel = { kind: 'program', personId: person, program }
        return places instanceof Refusal
          ? places
          : {
              ...base,
              level: here,
              chain: [instance, { kind: 'person', personId: person }, here],
              whose: said,
              places,
            }
      }
      case 'agent': {
        const agent = await agentOf?.(call, input.id)
        if (agent === undefined) return new Refusal('UnknownConversation')
        if (agent instanceof Refusal) return agent
        const places = await placesOf(agent.owner, null)
        if (places instanceof Refusal) return places
        const { organizationId } = agent
        const has = (kind: GrantedKind) => (it: Named) => grantsGive(agent.grants, kind, it.id)
        const here: PermissionLevel = { kind: 'agent', agentId: agent.id }
        return {
          level: here,
          chain: [
            instance,
            ...(organizationId === null ? [] : [{ kind: 'organization', organizationId } as const]),
            { kind: 'person', personId: agent.owner },
            here,
          ],
          whose: () => quoted(agent.title),
          places: {
            connectors: places.connectors.filter(has('connector')),
            machines: places.machines.filter(has('machine')),
          },
          forOwner: agent.owner !== person,
        }
      }
    }
  }

  /** The answers that reach a call made at the level, those set there included. */
  const reaching = async (place: Place): Promise<readonly Permission[] | Refusal> => {
    const found = await Promise.all(place.chain.map((level) => store.at(level)))
    const all: Permission[] = []
    for (const it of found) {
      if (!it.ok) return unavailable()
      all.push(...it.value)
    }
    return all
  }

  const sourceOf = async (
    from: Permission,
    byOwner?: true,
  ): Promise<PermissionSource | Refusal> => {
    const { level, on } = from
    if (byOwner && level.kind === 'person') return { level: 'owner', on: placeOf(on) }
    if (level.kind !== 'organization') return { level: level.kind, on: placeOf(on) }
    const found = await organizationNamed(level.organizationId)
    return found instanceof Refusal
      ? found
      : chosenBy({ level: 'organization', name: found.name, on: placeOf(on) }, { owner: null })
  }

  /**
   * What Wica does with an action nobody set an answer for; `null` when it depends on the call. A
   * program has nothing of its own to act on, as an agent has.
   */
  const unsetOf = (on: PermissionTarget, { level }: Place): Answer | null => {
    if (on.action === undefined) return on.connectorId === undefined ? null : 'ask'
    if (on.connectorId !== undefined) return 'ask'
    const service = options.actions().find((it) => it.name === on.action)
    if (service === undefined) return 'ask'
    if (service.kind === 'read' || service.kind === 'own') return 'yolo'
    return service.own === undefined || level.kind === 'program' ? 'ask' : null
  }

  const answered = async (
    { answer, from, byOwner }: Decision,
    on: PermissionTarget,
    place: Place,
  ) => {
    if (from === null) return { answer: unsetOf(on, place), from: null }
    const source = await sourceOf(from, byOwner)
    return source instanceof Refusal ? source : { answer, from: source }
  }

  /** What `all` answers for `on` at the level, held back by whoever owns what it names. */
  const decidedAt = async (
    place: Place,
    all: readonly Permission[],
    on: PermissionTarget,
  ): Promise<PermissionHeld | Refusal> => {
    const limits = await limitsOn({ ...store, thingOf: options.thingOf }, place.chain, all, on)
    if (!limits.ok) return unavailable()
    return answered(answerTo(all, askerAt(place), on, 'ask', limits.value), on, place)
  }

  /** One line of the level: what is set there, and what holds with it and without it. */
  const viewOf = async (
    place: Place,
    all: readonly Permission[],
    on: PermissionTarget,
    named: Named | undefined,
    set: Permission | undefined,
  ): Promise<PermissionView | Refusal> => {
    const without = all.filter((it) => !(sameLevel(it.level, place.level) && sameTarget(it.on, on)))
    const [above, holds] = await Promise.all([
      decidedAt(place, without, on),
      decidedAt(place, all, on),
    ])
    if (above instanceof Refusal) return above
    if (holds instanceof Refusal) return holds
    const shown = { on: placeOf(on), name: named?.name ?? null, answer: set?.answer ?? null }
    return chosenBy({ ...shown, above, holds }, named?.whose ?? { owner: null })
  }

  const view = async (place: Place, person: string): Promise<PermissionsView | Refusal> => {
    const [all, warned] = await Promise.all([reaching(place), store.warned(person)])
    if (all instanceof Refusal) return all
    if (!warned.ok) return unavailable()
    const set = all.filter((it) => sameLevel(it.level, place.level))
    const { connectors, machines } = place.places
    const nameAt = ({ connectorId, machineId }: PermissionTarget) =>
      connectors.find(({ id }) => id === connectorId) ?? machines.find(({ id }) => id === machineId)
    const listed: PermissionTarget[] = [
      {},
      ...connectors.map(({ id }) => ({ connectorId: id })),
      ...machines.map(({ id }) => ({ machineId: id })),
      ...options
        .actions()
        .filter(({ kind }) => kind === 'change' || kind === 'erases')
        .map(({ name }) => ({ action: name })),
    ]
    // An answer set above on something in sight is a line too, or nobody could change it here.
    const others = all
      .filter(({ level, on }) => sameLevel(level, place.level) || inSight(place, on))
      .map(({ on }) => on)
      .filter((on, index, them) => index === them.findIndex((it) => sameTarget(it, on)))
      .filter((on) => !listed.some((it) => sameTarget(it, on)))
    const permissions: PermissionView[] = []
    for (const on of [...listed, ...others]) {
      const held = set.find((it) => sameTarget(it.on, on))
      const one = await viewOf(place, all, on, nameAt(on), held)
      if (one instanceof Refusal) return one
      permissions.push(one)
    }
    return {
      permissions,
      alwaysAsked: options
        .actions()
        .filter(({ kind }) => kind === 'erases')
        .map(({ name }) => name),
      warned: warned.value,
      stricter: stricterAt(place, all).length,
    }
  }

  /** The answers set at the level for less than everything that still ask or refuse. */
  const stricterAt = (place: Place, all: readonly Permission[]) => {
    const always = new Set(options.actions().flatMap((it) => (it.kind === 'erases' ? it.name : [])))
    return all.filter(
      ({ level, on, answer }) =>
        sameLevel(level, place.level) &&
        !sameTarget(on, {}) &&
        // What erases for ever asks whatever is answered.
        (answer === 'no' || (answer === 'ask' && !always.has(on.action ?? ''))),
    )
  }

  /** The change the input asks for, checked: where, on what and the answer, `null` for as above. */
  const changeOf = async (call: ServiceCall, input: Input) => {
    const answer = input.answer === 'above' ? null : ANSWERS.find((it) => it === input.answer)
    if (answer === undefined)
      return new Refusal('InvalidRequest', 'The answer is no, ask, yolo or above.')
    const place = await at(call, input, true)
    if (place instanceof Refusal) return place
    const { service, machine, action } = input
    if (service !== undefined && machine !== undefined)
      return new Refusal('InvalidRequest', 'Name a service or a machine, not both.')
    const on: PermissionTarget = {
      ...(service === undefined ? {} : { connectorId: idOf(service) }),
      ...(machine === undefined ? {} : { machineId: idOf(machine) }),
      ...(action === undefined ? {} : { action: idOf(action) }),
    }
    const all = await reaching(place)
    if (all instanceof Refusal) return all
    const held = all.find((it) => sameLevel(it.level, place.level) && sameTarget(it.on, on))
    const { connectors, machines } = place.places
    const where = [...connectors, ...machines].find(
      ({ id }) => id === on.connectorId || id === on.machineId,
    )
    // What is set stays in reach of the one who set it, even once the thing itself no longer is.
    if (held === undefined && where === undefined && (on.connectorId ?? on.machineId) !== undefined)
      return new Refusal('NotFound', 'It is not among what may be named there: read_permissions.')
    if (on.action === '') return new Refusal('InvalidRequest', 'Name a tool, or leave it out.')
    // Someone who manages an agent for its owner may only have it do less.
    const refuses = all.some(
      ({ level, answer: set }) =>
        set === 'no' && (level.kind === 'person' || level.kind === 'agent'),
    )
    if (place.forOwner && !(answer === 'no' || (answer === 'ask' && !refuses)))
      return new Refusal('Forbidden', 'Only its owner lets this Wicamarade do more.')
    if (input.alone === true && !(answer === 'yolo' && sameTarget(on, {})))
      return new Refusal('InvalidRequest', 'alone goes with yolo for everything.')
    const gone = input.alone === true ? stricterAt(place, all) : []
    return { place, on, answer, where: where?.name ?? null, all, gone }
  }
  type Change = Exclude<Awaited<ReturnType<typeof changeOf>>, Refusal>

  const onWords = (say: Say, { on, where: named }: Change) => {
    const where = named === null ? '' : quoted(named)
    if (on.action === undefined)
      return where === ''
        ? say('agreements', 'everything')
        : say('agreements', 'everythingOn', { where })
    // The tools of a service, or of whoever hosts this Wica, are not known here: the person reads
    // that a name matches none, which may be a mistake of the agent that proposes it.
    const known =
      on.connectorId !== undefined || options.actions().some(({ name }) => name === on.action)
    const called = quoted(on.action.replaceAll('_', ' '))
    const action = known ? called : say('agreements', 'unknownAction', { action: called })
    return where === '' ? action : say('agreements', 'actionOn', { action, where })
  }

  const LEVEL = {
    level: oneOf(
      LEVELS,
      'Whose calls: all the agents of the person (the default), one agent, one program the person connected, everyone in an organization, or everyone on this Wica.',
    ),
    id: text('The id of the agent, the program or the organization, for these three levels.'),
  }

  return [
    {
      name: 'read_permissions',
      kind: 'read',
      right: (call, input) => denied(call, input, false),
      description:
        'Read what may go ahead without asking the person: for everything, each service, each machine and each action, the answer set at this level, and the one that holds when none is.',
      input: object(LEVEL),
      async run(call, input) {
        const place = await at(call, input, false)
        return place instanceof Refusal ? place : view(place, call.person)
      },
    },
    {
      name: 'set_permission',
      kind: 'permission',
      right: (call, input) => denied(call, input, true),
      description:
        'Set what happens when everything, a service, a machine or an action is used: no refuses it, ask has the person agree each time, yolo goes ahead without asking, and above leaves it to the level above. What erases for ever always asks.',
      input: object(
        {
          ...LEVEL,
          service: text('The id of a service, from read_permissions; everything when left out.'),
          machine: text('The id of a machine, from read_permissions.'),
          action: text('The name of one tool, alone or on that service or machine.'),
          answer: oneOf([...ANSWERS, 'above'], 'The answer.'),
          alone: flag(
            'With yolo for everything: true also removes the stricter answers set at this level for one service, machine or action. Left out, they stay.',
          ),
        },
        ['answer'],
      ),
      async says(call, input) {
        const change = await changeOf(call, input)
        if (change instanceof Refusal) return change
        const { place, on, answer, all, gone } = change
        if (answer !== null)
          return (say, language) =>
            [
              say('agreements', 'answers', {
                whose: place.whose(say, language),
                what: onWords(say, change),
                does: say('agreements', answer),
              }),
              ...(answer === 'yolo' && gone.length > 0
                ? [say('agreements', 'stricter', { count: gone.length })]
                : []),
              ...(answer === 'yolo' ? [say('agreements', 'erasesAsk')] : []),
            ].join(' ')
        const without = all.filter(
          (it) => !(sameLevel(it.level, place.level) && sameTarget(it.on, on)),
        )
        const left = await decidedAt(place, without, on)
        if (left instanceof Refusal) return left
        const then = left.answer
        const does = then ?? (on.action === undefined ? 'readsFreely' : 'ownOnly')
        return (say, language) =>
          say('agreements', 'answersAbove', {
            whose: place.whose(say, language),
            what: onWords(say, change),
            does: say('agreements', does),
          })
      },
      async run(call, input) {
        const change = await changeOf(call, input)
        if (change instanceof Refusal) return change
        const { place, on, answer, gone } = change
        const set = await store.set(place.level, on, answer)
        if (!set.ok)
          return set.failure._tag === 'NotFound' ? new Refusal('NotFound') : unavailable()
        for (const stricter of gone) {
          const removed = await store.set(place.level, stricter.on, null)
          if (!removed.ok) return unavailable()
        }
        if (answer === 'yolo') {
          const told = await store.warn(call.person, options.now())
          if (!told.ok) return unavailable()
        }
        return view(place, call.person)
      },
    },
  ]
}
