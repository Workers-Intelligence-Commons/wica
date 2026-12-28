// The contract of the authorization module (ADR 0020, 0040): one question, whether a principal may
// do an action on a resource. Every route of the API, every tool given to an agent and every stream
// that opens asks it, so who may do what is decided in one place. The module also holds what every
// resource shares: its owner, who it is shared with (ADR 0082), the one rule that places it, and what
// each agent of a person gets. What may go ahead without asking is the permissions' (ADR 0084).

import type { GrantedKind, Grants, Principal } from '../auth/port.ts'
import type { Access, AccessTo, SharedKind } from '../access-rows.ts'
import { type Audience, type Owner, ownerKey } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import { type Action, ACTIONS } from './actions.ts'

export type { GrantedKind, Grants, Principal }
export * from './actions.ts'
export {
  type Access,
  ACCESS_LEVELS,
  type AccessLevel,
  type AccessTo,
  SHARED_KINDS,
  type SharedKind,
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

/** Whether `grants` give the resource `id` of `kind`. */
export const grantsGive = (grants: Grants, kind: GrantedKind, id: string): boolean => {
  const ids = grants[kind]
  return ids === null || ids.includes(id)
}

/** Whether `grants` give at least one resource of `kind`. */
export const givesAny = (grants: Grants, kind: GrantedKind): boolean => grants[kind]?.length !== 0

/** What both grants give: an agent another one makes gets its own within its maker's. */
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

/** A conversation as its agent's principal acts: what makes up its identity and its grants. */
export type AgentConversation = {
  readonly id: string
  readonly owner: string
  readonly grants: Grants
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
  return {
    kind: 'agent',
    agentId: seat?.agent ?? agent.id,
    personId: agent.owner,
    ...(seat === null ? {} : { conversationId: agent.id }),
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

export type AccessFailure = {
  readonly _tag: 'StorageUnavailable'
  readonly cause: unknown
}

/**
 * Who each thing is shared with (ADR 0082). It says what was given, and decides nothing: the
 * authorization reads it.
 */
export interface AccessStore {
  /** The accesses to a thing, everyone's first, then organizations' and people's by identifier. */
  of(kind: SharedKind, id: string): Promise<Result<readonly Access[], AccessFailure>>
  /** Those of them that reach the audience: theirs, their organizations' and everyone's. */
  reaching(
    kind: SharedKind,
    id: string,
    audience: Audience,
  ): Promise<Result<readonly Pick<Access, 'to' | 'level'>[], AccessFailure>>
  /** Everything shared with the audience, by kind, then by identifier. */
  sharedWith(
    audience: Audience,
  ): Promise<
    Result<
      readonly ({ readonly kind: SharedKind; readonly id: string } & Pick<
        Access,
        'to' | 'level'
      >)[],
      AccessFailure
    >
  >
  /** The things the person shared with someone from an access of theirs, not for the owner. */
  givenFromAccess(
    personId: string,
  ): Promise<Result<readonly { readonly kind: SharedKind; readonly id: string }[], AccessFailure>>
  /**
   * Shares a thing, or changes how far it is shared with the same ones. `room` is the room of a
   * folder. It fails when the thing, the person or the organization is unknown.
   */
  give(
    kind: SharedKind,
    id: string,
    access: Access,
    room?: string,
  ): Promise<Result<void, AccessFailure | { readonly _tag: 'NotFound' }>>
  /** Takes back what was given; whether there was something. */
  take(kind: SharedKind, id: string, to: AccessTo): Promise<Result<boolean, AccessFailure>>
  /** Forgets the folders of shelves that are gone, and who they were shared with. */
  forgetFolders(ids: readonly string[]): Promise<Result<void, AccessFailure>>
}

export * from './http.ts'
export * from './rights.ts'
export * from './shared-further.ts'
export * from './under-way.ts'
