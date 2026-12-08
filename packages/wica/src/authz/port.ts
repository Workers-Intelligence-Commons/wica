// The contract of the authorization module (ADR 0020): one question, whether a principal may do an
// action on a resource. Every route of the API, every tool given to an agent and every stream that
// opens asks it, so who may do what is decided in one place.

import { ALL_RIGHTS, type Principal } from '../auth/port.ts'
import type { Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'

export type { Principal }

/**
 * Every action Wica decides on, a closed list. A role, a credential's rights and an agent's
 * rights are sets of these.
 */
export const ACTIONS = [
  // Agents, sub-agents and loose threads.
  /** See an agent, its conversation and its sub-agents; on a person, list their agents. */
  'agent.see',
  /** Send to an agent, answer its questions and permissions, stop it and resume it. */
  'agent.talk',
  /** Rename, stop, time, budget an agent, give it a webhook, and contribute its conversation. */
  'agent.manage',
  /** Give an agent its own tools: its history, its memory, its notifications and its questions. */
  'agent.tools',
  /** Create an agent: on a person, one of theirs; on an organization, one that spends for it. */
  'agent.create',
  /** Start a loose thread. */
  'thread.start',
  /** See a loose thread and its conversation; on a person, search their threads. */
  'thread.see',
  /** Send to a loose thread and answer it. */
  'thread.talk',
  /** Turn a loose thread into an agent. */
  'thread.promote',
  // What agents use.
  'machine.use',
  /** Pair a machine, remove it and choose its Local servers. */
  'machine.manage',
  'connector.use',
  'connector.manage',
  /** See a skill and have it loaded in a conversation. */
  'skill.use',
  /** Create, edit and remove skills. */
  'skill.manage',
  /** Have Wica use a secret for a call. */
  'secret.use',
  /** Write, list and remove secrets. */
  'secret.manage',
  'model.use',
  'model.manage',
  // A person's own settings.
  /** Read and change one's notification, permission, consent and contributor settings. */
  'settings.manage',
  // Administration.
  /** See an organization and its members. */
  'organization.see',
  /** Add, remove and change members below owner. */
  'organization.administer',
  /** Make or remove owners. */
  'organization.own',
  /** Set the caps of the levels above agents. */
  'quota.set',
  /** Create organizations, name the instance's admins, and administer every organization. */
  'instance.administer',
] as const

export type Action = (typeof ACTIONS)[number]

/** The kinds of resource that have an owner and a visibility (ADR 0004). */
export type PlacedKind = 'agent' | 'thread' | 'machine' | 'model' | 'secret' | 'connector' | 'skill'

/**
 * What an action is done on. A person stands for what is theirs before it exists or as a whole:
 * their settings, the list of their agents, a new agent or thread.
 */
export type Resource =
  | { readonly kind: 'instance' }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: PlacedKind; readonly id: string; readonly placement: Placement }

export type AuthorizationFailure = { readonly _tag: 'RightsUnavailable'; readonly cause: unknown }

/** Decides every action of Wica. */
export interface Authorization {
  /**
   * Whether `principal` may do `action` on `resource`. An agent may do no more than its person,
   * and no more than its own rights.
   */
  may(
    principal: Principal,
    action: Action,
    resource: Resource,
  ): Promise<Result<boolean, AuthorizationFailure>>
}

/**
 * The owner id of what a principal creates: a person's id, or for a guest an id of its own that
 * no person has.
 */
export function ownerIdOf(principal: Principal): string {
  return principal.kind === 'guest' ? guestOwnerId(principal.guestId) : principal.personId
}

const GUEST_OWNER = 'guest:'

export const guestOwnerId = (guestId: string): string => `${GUEST_OWNER}${guestId}`

/**
 * A person acting with every right of theirs, for a check made on their behalf once the request's
 * own credential was checked, such as by Wica's agents module.
 */
export function asPerson(personId: string): Principal {
  return { kind: 'person', personId, credential: 'local', rights: [ALL_RIGHTS] }
}

/**
 * An agent or a loose thread acting for its owner with every right of that owner: an agent of a
 * person, or the guest itself for a guest's thread.
 */
export function asAgent(agent: { readonly id: string; readonly owner: string }): Principal {
  if (agent.owner.startsWith(GUEST_OWNER))
    return { kind: 'guest', guestId: agent.owner.slice(GUEST_OWNER.length) }
  return { kind: 'agent', agentId: agent.id, personId: agent.owner, rights: [ALL_RIGHTS] }
}
