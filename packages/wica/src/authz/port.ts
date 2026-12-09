// The contract of the authorization module (ADR 0020, 0040): one question, whether a principal may
// do an action on a resource. Every route of the API, every tool given to an agent and every stream
// that opens asks it, so who may do what is decided in one place. The module also holds what every
// resource shares: its owner and visibility (ADR 0004), the one rule that places it, what each agent
// of a person gets, and how the rules on tool calls of each level combine.

import type { PermissionAnswer, PermissionRequest } from '@workers-intelligence-commons/harness'
import { type PermissionRule, ruleMatches } from '@workers-intelligence-commons/harness/permissions'
import type { GrantedKind, Grants, Principal } from '../auth/port.ts'
import { type Owner, ownerKey } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import type { Action } from './actions.ts'

export type { GrantedKind, Grants, Principal }
export * from './actions.ts'

// ---------------------------------------------------------------------------------------------
// Guests

const GUEST_OWNER = 'guest:'

/**
 * The person id of a guest: a person created without an account (ADR 0040), named by the id of
 * the guest key that signs it in.
 */
export const guestOwnerId = (guestId: string): string => `${GUEST_OWNER}${guestId}`

/** Whether `personId` is a guest's, who has no account yet. */
export const isGuest = (personId: string): boolean => personId.startsWith(GUEST_OWNER)

/** The id of the guest key of a guest's person id. */
export const guestIdOf = (personId: string): string => personId.slice(GUEST_OWNER.length)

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
    credential: isGuest(personId) ? 'guest' : 'local',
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

/** What both lists give, where `null` is every resource of the kind. */
const both = (x: readonly string[] | null, y: readonly string[] | null) =>
  x === null ? y : y === null ? x : x.filter((id) => y.includes(id))

/** What both grants give: a sub-agent's are its own within its parent's. */
export function narrower(a: Grants, b: Grants): Grants {
  return {
    connector: both(a.connector, b.connector),
    machine: both(a.machine, b.machine),
    skill: both(a.skill, b.skill),
    model: both(a.model, b.model),
  }
}

/** Whether `grants` give the resource `id` of `kind`. */
export const grantsGive = (grants: Grants, kind: GrantedKind, id: string): boolean => {
  const ids = grants[kind]
  return ids === null || ids.includes(id)
}

/**
 * The actions an agent may do at all, within its person's: work in its own conversation, start
 * sub-agents, use what it was given, and save a skill once its person approves. It administers
 * nothing and manages nothing else of its person's.
 */
export const AGENT_ACTIONS: readonly Action[] = [
  'conversation.see',
  'conversation.talk',
  'agent.tools',
  'agent.create',
  'machine.use',
  'connector.use',
  'skill.use',
  'skill.manage',
  'secret.use',
  'model.use',
]

/** A conversation as its agent's principal acts: what makes up its identity and its grants. */
export type AgentConversation = {
  readonly id: string
  readonly owner: string
  readonly parentId: string | null
  readonly grants: Grants
}

/**
 * The principal of a conversation's agent: it acts on behalf of its person with the rights of an
 * agent, and only with the resources its person gave it. A conversation without agent acts the
 * same way, with every resource its person may use.
 */
export function asAgent(agent: AgentConversation): Principal & { readonly kind: 'agent' } {
  return {
    kind: 'agent',
    agentId: agent.id,
    personId: agent.owner,
    ...(agent.parentId === null ? {} : { parentAgentId: agent.parentId }),
    rights: AGENT_ACTIONS,
    grants: agent.grants,
  }
}

/**
 * The grants of a sub-agent `parent` starts: what it asks within what `parent` has, since a
 * sub-agent never gets more than its parent.
 */
export function delegate(parent: Pick<AgentConversation, 'grants'>, wanted: Grants): Grants {
  return narrower(parent.grants, wanted)
}

// ---------------------------------------------------------------------------------------------
// Model accesses

/** The id of the access `owner` connected to `provider`, such as `person:ada/anthropic`. */
export const modelAccessId = (owner: Owner, provider: string): string =>
  `${ownerKey(owner)}/${provider}`

// ---------------------------------------------------------------------------------------------
// Rules on tool calls

/** How strict an answer is: a lower level may raise it, never lower it. */
const STRICTNESS = { allow: 0, pending: 1, deny: 2 } as const

/**
 * The answer to a tool call of rules set at several levels (ADR 0040), from the widest, such as
 * Wica's own, the instance's, an organization's, the person's and the agent's. At each level the
 * first rule that matches answers; the call gets the strictest of these answers, so a level below
 * can ask where one above allows, or deny where one above asks, but never allow what one above
 * denies or asks. When no level answers, `defaults` do, then `otherwise`.
 */
export function cascade(
  levels: readonly (readonly PermissionRule[])[],
  request: PermissionRequest,
  defaults: readonly PermissionRule[],
  otherwise: PermissionAnswer,
): PermissionAnswer {
  let strictest: PermissionAnswer | null = null
  for (const rules of levels) {
    const rule = rules.find((it) => ruleMatches(it, request))
    if (rule === undefined) continue
    const answer = answerOf(rule)
    if (strictest === null || STRICTNESS[answer.answer] > STRICTNESS[strictest.answer])
      strictest = answer
  }
  if (strictest !== null) return strictest
  const rule = defaults.find((it) => ruleMatches(it, request))
  return rule ? answerOf(rule) : otherwise
}

function answerOf(rule: PermissionRule): PermissionAnswer {
  const decidedBy = rule.name ?? 'rules'
  switch (rule.answer) {
    case 'allow':
      return { answer: 'allow', decidedBy }
    case 'deny':
      return { answer: 'deny', reason: rule.reason, decidedBy }
    case 'pending':
      return { answer: 'pending', decidedBy }
  }
}

export type RuleStoreFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/**
 * The rules of the levels above a person: the instance's and each organization's, by the owner key
 * of the level (`instance`, `organization:<id>`). A person's and an agent's rules live with their
 * conversations.
 */
export interface RuleStore {
  /** The rules of the level, in order; none when nobody set them. */
  rules(level: string): Promise<Result<readonly PermissionRule[], RuleStoreFailure>>
  /** Replaces the rules of the level. */
  setRules(
    level: string,
    rules: readonly PermissionRule[],
    at: Date,
  ): Promise<Result<void, RuleStoreFailure>>
}

export * from './http.ts'
