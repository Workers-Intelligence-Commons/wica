// The contract of the authorization module (ADR 0020, 0040): one question, whether a principal may
// do an action on a resource. Every route of the API, every tool given to an agent and every stream
// that opens asks it, so who may do what is decided in one place. The module also holds what every
// resource shares: its owner and visibility (ADR 0004), the one rule that places it, what each agent
// of a person gets, and how the rules on tool calls of each level combine.

import type { ToolRule } from '@workers-intelligence-commons/wica-client/api'
import type { PermissionAnswer, PermissionRequest } from '@workers-intelligence-commons/harness'
import { type PermissionRule, ruleMatches } from '@workers-intelligence-commons/harness/permissions'
import type { GrantedKind, Grants, Principal, TemporaryGrant } from '../auth/port.ts'
import type { Access, AccessTo, SharedKind } from '../access-rows.ts'
import { type Audience, type Owner, ownerKey } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import { type Action, ACTIONS } from './actions.ts'

export type { GrantedKind, Grants, Principal, TemporaryGrant }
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

/** What both lists give, where `null` is every resource of the kind. */
const both = (x: readonly string[] | null, y: readonly string[] | null) =>
  x === null ? y : y === null ? x : x.filter((id) => y.includes(id))

const isFor = (kind: GrantedKind, id: string) => (it: TemporaryGrant) =>
  it.kind === kind && it.id === id

/** Whether the lists of `grants` give the resource, whatever is given or taken until a moment. */
export const lists = (grants: Grants, kind: GrantedKind, id: string): boolean => {
  const ids = grants[kind]
  return ids === null || ids.includes(id)
}

/**
 * `temporary` with `one` over what it holds: those of the same resource that end no later never
 * show again, so they go, and the others apply again once it ends. Each resource's are then in the
 * order they end, the one that applies first.
 */
export const overlaid = (
  temporary: readonly TemporaryGrant[],
  one: TemporaryGrant,
): readonly TemporaryGrant[] => {
  const covered = (it: TemporaryGrant) =>
    isFor(one.kind, one.id)(it) && new Date(it.until) <= new Date(one.until)
  return [one, ...temporary.filter((it) => !covered(it))]
}

/**
 * What both grants give, at every moment: an agent another one makes gets its own within its
 * maker's. What one
 * takes away stays away, and what one gives until a moment is given only while the other gives it
 * too, so no longer than the first of the two ends.
 */
export function narrower(a: Grants, b: Grants): Grants {
  const all = [...(a.temporary ?? []), ...(b.temporary ?? [])]
  const temporary = all
    .filter(({ kind, id }, i) => all.findIndex(isFor(kind, id)) === i)
    .flatMap(({ kind, id }) => {
      const ends = [...new Set(all.filter(isFor(kind, id)).map((it) => Date.parse(it.until)))]
      // From the last end back, one entry for each stretch that differs from what follows it.
      let after = lists(a, kind, id) && lists(b, kind, id)
      const stretches: TemporaryGrant[] = []
      for (const end of ends.toSorted((x, y) => y - x)) {
        const before = new Date(end - 1)
        const given = grantsGive(a, kind, id, before) && grantsGive(b, kind, id, before)
        if (given !== after)
          stretches.unshift({ kind, id, given, until: new Date(end).toISOString() })
        after = given
      }
      return stretches
    })
  return {
    connector: both(a.connector, b.connector),
    machine: both(a.machine, b.machine),
    skill: both(a.skill, b.skill),
    model: both(a.model, b.model),
    ...(temporary.length > 0 ? { temporary } : {}),
  }
}

/** Whether `grants` give the resource `id` of `kind` at `at`. */
export const grantsGive = (grants: Grants, kind: GrantedKind, id: string, at: Date): boolean => {
  const applies = (grants.temporary ?? [])
    .filter((it) => isFor(kind, id)(it) && new Date(it.until) > at)
    .toSorted((x, y) => Date.parse(x.until) - Date.parse(y.until))[0]
  return applies?.given ?? lists(grants, kind, id)
}

const temporaryIds = (grants: Grants, kind: GrantedKind) =>
  (grants.temporary ?? []).filter((it) => it.kind === kind).map(({ id }) => id)

/** Whether `grants` give at least one resource of `kind` at `at`. */
export const givesAny = (grants: Grants, kind: GrantedKind, at: Date): boolean => {
  const listed = grants[kind]
  return (
    listed === null ||
    [...listed, ...temporaryIds(grants, kind)].some((id) => grantsGive(grants, kind, id, at))
  )
}

/**
 * Whether `grants` give every resource of `kind` at `at`, those to come included: what acts on all
 * of them at once needs it.
 */
export const givesEvery = (grants: Grants, kind: GrantedKind, at: Date): boolean =>
  grants[kind] === null &&
  temporaryIds(grants, kind).every((id) => grantsGive(grants, kind, id, at))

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

// ---------------------------------------------------------------------------------------------
// Rules on tool calls

/**
 * A rule with its moments (ADR 0056): it ends by itself at `until`, and one set aside applies again
 * from `since`. One with a `program` answers the calls of that program alone, and one `onlyAgents`
 * those of agents alone.
 */
export type TimedRule = ToolRule

/** Whether the rule applies at `at`. */
export const applies = ({ until, since }: TimedRule, at: string): boolean => {
  const moment = new Date(at)
  return (
    (until === undefined || moment < new Date(until)) &&
    (since === undefined || moment >= new Date(since))
  )
}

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
  levels: readonly (readonly TimedRule[])[],
  /** `program` is the program that calls, when one does: a rule of another never answers it. */
  request: PermissionRequest & { readonly program?: string },
  defaults: readonly PermissionRule[],
  otherwise: PermissionAnswer,
): PermissionAnswer {
  let strictest: PermissionAnswer | null = null
  for (const rules of levels) {
    const rule = rules.find(
      (it) =>
        applies(it, request.at) && callerMatches(it, request.program) && ruleMatches(it, request),
    )
    if (rule === undefined) continue
    const answer = answerOf(rule)
    if (strictest === null || STRICTNESS[answer.answer] > STRICTNESS[strictest.answer])
      strictest = answer
  }
  if (strictest !== null) return strictest
  const rule = defaults.find((it) => ruleMatches(it, request))
  return rule ? answerOf(rule) : otherwise
}

/**
 * The rule the person adds by answering “Always allow” to an agent's call of `tool`: first among
 * theirs, for agents alone, so that a program they asked to be asked about each time still asks.
 */
export const alwaysAllows = (tool: string): TimedRule => ({
  tool,
  answer: 'allow',
  onlyAgents: true,
})

/** Whether a rule answers the calls of `program`, or of an agent when it is absent. */
const callerMatches = (rule: TimedRule, program: string | undefined): boolean =>
  rule.program === undefined
    ? rule.onlyAgents !== true || program === undefined
    : rule.program === program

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
export * from './rights.ts'
export * from './under-way.ts'
