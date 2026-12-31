// The contract of the authorization module (ADR 0020, 0040): one question, whether a principal may
// do an action on a resource. Every route of the API, every tool given to an agent and every stream
// that opens asks it, so who may do what is decided in one place. The module also holds what every
// resource shares: its owner, who it is shared with (ADR 0082), the one rule that places it, and what
// each agent of a person gets. What may go ahead without asking is the permissions' (ADR 0084).

import type { GrantedKind, Grants, Principal } from '../auth/port.ts'
import { type Owner, ownerKey } from '../orgs/port.ts'
import type { AroundView, ConversationView } from '@workers-intelligence-commons/wica-client/api'
import { type Action, ACTIONS, type Resource } from './actions.ts'

export type { GrantedKind, Grants, Principal }
export * from './actions.ts'
export * from './daily.ts'
export * from './levels.ts'
export {
  type Access,
  ACCESS_LEVELS,
  type AccessLevel,
  type AccessTo,
  isLinked,
  isPaid,
  LINKED_KINDS,
  type LinkedKind,
  PAID_KINDS,
  type PaidBy,
  type PaidKind,
  type Reaching,
  SHARED_KINDS,
  type SharedKind,
  wider,
} from '../access-rows.ts'

/** The person a principal acts for: a person's own id, or an agent's person. */
export const ownerIdOf = (principal: Principal): string => principal.personId

// ---------------------------------------------------------------------------------------------
// Principals acting for a person

/**
 * A person acting with every right of theirs, for a check made on their behalf once the request's
 * own credential was checked, such as by Wica's agents module.
 */
export function asPerson(personId: string): Principal {
  return {
    kind: 'person',
    personId,
    credential: 'local',
    rights: ['wica'],
  }
}

/**
 * The kinds of resource a person chooses, for each agent, which ones it gets (ADR 0040): its
 * Connectors (ADR 0033), its machines, its skills and its model accesses.
 */
export const GRANTED_KINDS: readonly GrantedKind[] = ['connector', 'machine', 'skill', 'model']

/** Every resource the person may use, as a conversation without agent gets. */
export const EVERY_GRANT: Grants = { connector: null, machine: null, skill: null, model: null }

/** Nothing at all, as an agent that was given nothing. */
export const NO_GRANT: Grants = { connector: [], machine: [], skill: [], model: [] }

/** What both lists give, where `null` is every resource of the kind. */
const both = (x: readonly string[] | null, y: readonly string[] | null) =>
  x === null ? y : y === null ? x : x.filter((id) => y.includes(id))

/**
 * Whether `grants` give the resource `id` of `kind`. Every skill a person may use is not one that
 * `another` person wrote: its text is theirs, so it is given by name (ADR 0082).
 */
export const grantsGive = (
  grants: Grants,
  kind: GrantedKind,
  id: string,
  another = false,
): boolean => {
  const ids = grants[kind]
  if (ids !== null) return ids.includes(id)
  return kind !== 'skill' || !another || (grants.shared?.includes(id) ?? false)
}

/** Whether `grants` give at least one resource of `kind`. */
export const givesAny = (grants: Grants, kind: GrantedKind): boolean => grants[kind]?.length !== 0

/**
 * What both grants give: an agent another one makes gets its own within its maker's. What was given
 * by name beside every skill stays with the one it was given to.
 */
export const narrower = (a: Grants, b: Grants): Grants => ({
  connector: both(a.connector, b.connector),
  machine: both(a.machine, b.machine),
  skill: both(a.skill, b.skill),
  model: both(a.model, b.model),
})

/**
 * The actions an agent may do at all: its person's, every one (ADR 0056), and only with the
 * resources its person gave it. What no agent does, such as changing a permission, is decided by
 * the services it calls, which know what each call would do.
 */
export const AGENT_ACTIONS: readonly Action[] = ACTIONS

/**
 * A conversation as its agent's principal acts: what makes up its identity, its grants and who asked
 * for its turn.
 */
export type AgentConversation = {
  readonly id: string
  readonly owner: string
  readonly grants: Grants
  readonly askedBy?: readonly string[]
  readonly begunBy?: readonly string[]
  readonly repeats?: boolean
  /** For the seat of an agent in a channel, that agent, whose identity it acts under (ADR 0057). */
  readonly place:
    | { readonly kind: 'seat'; readonly agent: string }
    | { readonly kind: 'channel' }
    | { readonly kind: 'house' }
    | { readonly kind: 'newcomer' }
    | null
}

/**
 * The principal of a conversation's agent: it acts on behalf of its person with their rights, and
 * only with the resources its person gave it. A conversation without agent acts the
 * same way, with every resource its person may use. A seat acts as its agent, in the seat.
 */
export function asAgent(agent: AgentConversation): Principal & { readonly kind: 'agent' } {
  const seat = agent.place?.kind === 'seat' ? agent.place : null
  const { askedBy = [], begunBy = askedBy } = agent
  const read = askedBy.filter((id) => !begunBy.includes(id))
  return {
    kind: 'agent',
    agentId: seat?.agent ?? agent.id,
    personId: agent.owner,
    ...(seat === null ? {} : { conversationId: agent.id }),
    ...(askedBy.length === 0 ? {} : { askedBy }),
    ...(read.length === 0 ? {} : { read }),
    ...(read.length > 0 && agent.repeats === true ? { repeats: true } : {}),
    rights: AGENT_ACTIONS,
    grants: agent.grants,
  }
}

/**
 * The grants of an agent another one makes: what it asks within what its maker has (ADR 0057).
 */
export function delegate(parent: Pick<AgentConversation, 'grants'>, wanted: Grants): Grants {
  return narrower(parent.grants, wanted)
}

// ---------------------------------------------------------------------------------------------
// Model accesses

/** The id of the access `owner` connected to `provider`, such as `person:ada/anthropic`. */
export const modelAccessId = (owner: Owner, provider: string): string =>
  `${ownerKey(owner)}/${provider}`

export * from './access.ts'
export * from './askers.ts'
export * from './http.ts'
export * from './rights.ts'
export * from './shared-further.ts'
export * from './under-way.ts'

/** A thing that can be shared, as it is now. */
export type SharedThing = {
  readonly name: string
  readonly resource: Extract<Resource, { readonly placement: unknown }>
  /** The room of a folder. */
  readonly room?: string
  /** A Wicamarade or a channel as those who have it see it. */
  readonly view?: ConversationView
  /** The Wicamarades of a channel, with whose each one is. */
  readonly members?: AroundView['agents']
  /** Those of a channel at work in it now. */
  readonly working?: readonly string[]
}
