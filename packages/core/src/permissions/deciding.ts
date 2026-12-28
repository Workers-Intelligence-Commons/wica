// The answer the permissions give to one call of a tool (ADR 0084): this file says what the call is
// on, from what Wica put on the tool, reads the answers set for its caller, and gives the one that
// holds.

import type { PermissionAnswer, PermissionRequest } from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import type { PermissionPlace } from '@workers-intelligence-commons/wica-client/api'
import type { Principal } from '../auth/port.ts'
import type { Owner } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { programNamed } from './programs.ts'
import {
  type Answer,
  answerTo,
  type Asker,
  type Decision,
  type Limit,
  type Permission,
  type PermissionFailure,
  type PermissionLevel,
  type PermissionTarget,
} from './answers.ts'
import type { PermissionStore } from './store.ts'

/** Set on the tools of each Connector, which also name the Connector. */
export const CONNECTOR_TOOL_META = { source: 'wica-connector' } as const
/** Set on the tools that act on the person's machines, whose input names the machine. */
export const MACHINE_TOOL_META = { source: 'wica-machine' } as const

/** A proposal waits for the person whatever the answers say. */
export const PROPOSE_TOOL = 'propose_change'
/** The tools that ask the person something: having them agree first would ask twice. */
const ASKING: readonly string[] = [ASK_USER_TOOL, PROPOSE_TOOL]

/** What is read of a call to know what it is on. */
export type PermissionCall = Pick<PermissionRequest, 'tool' | 'input' | 'meta'>

/** What a call is on: whose it is, and the machine a service is reached through. */
export type Thing = {
  readonly owner: Owner
  readonly through?: { readonly machineId: string; readonly owner: Owner }
}

/** Whose the service or the machine of a target is; `null` for one that is gone. */
export type ThingOf = (
  on: PermissionTarget,
) => Promise<Result<Thing | null, { readonly _tag: string; readonly cause?: unknown }>>

/** What says whose a thing is, and what was answered by whoever owns it. */
export type Things = { readonly thingOf: ThingOf } & Pick<PermissionStore, 'at'>

export type DecidingOptions = {
  readonly store: Pick<PermissionStore, 'reaching'>
  /** Absent, nothing a call is on belongs to anyone else, nor goes through a machine. */
  readonly things?: Things
  /**
   * The identifier of the machine `person` names by `machine`; `null` when it is none of the paired
   * ones. Absent, no machine is reached here.
   */
  readonly machineOf?: (
    person: string,
    machine: string,
  ) => Promise<Result<string | null, PermissionFailure>>
}

export type Deciding = {
  /** What the call is on. */
  readonly targetOf: (
    person: string,
    call: PermissionCall,
  ) => Promise<Result<PermissionTarget, PermissionFailure>>
  /**
   * The answer that holds for the call, `unset` when nobody set one; `also` are read as if they
   * were set.
   */
  readonly decide: (
    asker: Asker,
    call: PermissionCall,
    unset: Answer,
    also?: readonly Permission[],
  ) => Promise<Result<Decision, PermissionFailure>>
}

/** What an answer is about, as the API says it. */
export const placeOf = ({ connectorId, machineId, action }: PermissionTarget): PermissionPlace => ({
  ...(connectorId === undefined ? {} : { service: connectorId }),
  ...(machineId === undefined ? {} : { machine: machineId }),
  ...(action === undefined ? {} : { action }),
})

/** Who calls, from the principal it acts as and the organization its conversation spends for. */
export function askerOf(principal: Principal, organizationId: string | null): Asker {
  const { personId } = principal
  if (principal.kind === 'agent') return { personId, organizationId, agentId: principal.agentId }
  const program = programNamed(principal.program ?? '')
  return { personId, organizationId, ...(program.kind === 'unknown' ? {} : { program }) }
}

/** The separator between the name of an account's tools and the name of the tool there (ADR 0024). */
const SEPARATOR = '__'

// What is asked `also` takes the place of what is set on the same thing at the same level.
const same = (a: Permission, b: Permission) =>
  a.level.kind === b.level.kind &&
  a.on.connectorId === b.on.connectorId &&
  a.on.machineId === b.on.machineId &&
  a.on.action === b.on.action

const levelOfOwner = (owner: Owner): PermissionLevel =>
  owner.kind === 'person'
    ? { kind: 'person', personId: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', organizationId: owner.organizationId }
      : { kind: 'instance' }

/** Whether the answers of the level are among those read for whoever calls. */
const reads = (all: readonly PermissionLevel[], level: PermissionLevel) =>
  all.some(
    (it) =>
      it.kind === level.kind &&
      (it.kind !== 'person' || level.kind !== 'person' || it.personId === level.personId) &&
      (it.kind !== 'organization' ||
        level.kind !== 'organization' ||
        it.organizationId === level.organizationId),
  )

const names = ({ on }: Permission, { connectorId, machineId }: PermissionTarget) =>
  (connectorId !== undefined && on.connectorId === connectorId) ||
  (machineId !== undefined && on.machineId === machineId)

/**
 * What holds a call back beside the answers that reach whoever makes it. Whoever owns the service or
 * the machine it is on says no there for everyone who uses it: an organization by all its answers,
 * and a person by those that name the thing, since the others are about their own Wicamarades. A
 * service reached through a machine does no more than the machine: what is answered for that one,
 * whole, holds there too. `callers` are the levels `set` was read at.
 */
export async function limitsOn(
  { thingOf, at }: Things,
  callers: readonly PermissionLevel[],
  set: readonly Permission[],
  on: PermissionTarget,
): Promise<Result<readonly Limit[], PermissionFailure>> {
  if (on.connectorId === undefined && on.machineId === undefined) return ok([])
  const found = await thingOf(on)
  if (!found.ok) return fail({ _tag: 'StorageUnavailable', cause: found.failure })
  if (found.value === null) return ok([])
  const { owner, through } = found.value
  const limits: Limit[] = []
  const ofOwner = async (whose: Owner, target: PermissionTarget) => {
    const level = levelOfOwner(whose)
    if (reads(callers, level)) return ok(undefined)
    const theirs = await at(level)
    if (!theirs.ok) return theirs
    const permissions =
      level.kind === 'person' ? theirs.value.filter((it) => names(it, target)) : theirs.value
    limits.push({ permissions, on: target, byOwner: true })
    return ok(undefined)
  }
  const read = await ofOwner(owner, on)
  if (!read.ok) return read
  if (through) {
    const machine = { machineId: through.machineId }
    const there = set.filter((it) => names(it, machine))
    for (const kinds of [['person', 'agent', 'program'], ['organization'], ['instance']])
      limits.push({
        permissions: there.filter(({ level }) => kinds.includes(level.kind)),
        on: machine,
      })
    const also = await ofOwner(through.owner, machine)
    if (!also.ok) return also
  }
  return ok(limits)
}

/** The levels whose answers reach a call of `asker`. */
export const levelsOf = ({
  personId,
  organizationId,
  agentId,
  program,
}: Asker): readonly PermissionLevel[] => [
  { kind: 'instance' },
  { kind: 'person', personId },
  ...(organizationId === null ? [] : [{ kind: 'organization', organizationId } as const]),
  ...(agentId === undefined ? [] : [{ kind: 'agent', agentId } as const]),
  ...(program === undefined ? [] : [{ kind: 'program', personId, program } as const]),
]

export function deciding({ store, machineOf, things }: DecidingOptions): Deciding {
  const targetOf: Deciding['targetOf'] = async (person, { tool, input, meta }) => {
    if (meta.source === CONNECTOR_TOOL_META.source) {
      const at = tool.indexOf(SEPARATOR)
      return ok({
        ...(typeof meta.connector === 'string' ? { connectorId: meta.connector } : {}),
        action: at < 0 ? tool : tool.slice(at + SEPARATOR.length),
      })
    }
    const machine = (input as { readonly machine?: unknown } | null)?.machine
    if (meta.source !== MACHINE_TOOL_META.source || typeof machine !== 'string' || !machineOf)
      return ok({ action: tool })
    const found = await machineOf(person, machine)
    if (!found.ok) return found
    return ok({ ...(found.value === null ? {} : { machineId: found.value }), action: tool })
  }
  return {
    targetOf,
    async decide(asker, call, unset, also = []) {
      const target = await targetOf(asker.personId, call)
      if (!target.ok) return target
      const set = await store.reaching(asker)
      if (!set.ok) return set
      const all = [...set.value.filter((it) => !also.some((one) => same(one, it))), ...also]
      const limits = things ? await limitsOn(things, levelsOf(asker), all, target.value) : ok([])
      if (!limits.ok) return limits
      const decided = answerTo(all, asker, target.value, unset, limits.value)
      if (ASKING.includes(call.tool) && decided.answer === 'ask')
        return ok({ ...decided, answer: 'yolo' })
      // A conversation opened before its tools named their Connector cannot tell a refused one.
      const unnamed =
        call.meta.source === CONNECTOR_TOOL_META.source && target.value.connectorId === undefined
      return ok(unnamed && decided.answer === 'yolo' ? { ...decided, answer: 'ask' } : decided)
    },
  }
}

/**
 * Those of these agents of the person whose calls go ahead without asking, whatever was answered
 * for one thing apart.
 */
export async function goingAhead(
  store: Pick<PermissionStore, 'at' | 'ofPerson'>,
  personId: string,
  agents: readonly { readonly id: string; readonly organizationId: string | null }[],
): Promise<Result<ReadonlySet<string>, PermissionFailure>> {
  const organizations = [...new Set(agents.flatMap(({ organizationId }) => organizationId ?? []))]
  const read = await Promise.all([
    store.ofPerson(personId),
    store.at({ kind: 'instance' }),
    ...organizations.map((organizationId) => store.at({ kind: 'organization', organizationId })),
  ])
  const all: Permission[] = []
  for (const it of read) {
    if (!it.ok) return it
    all.push(...it.value)
  }
  const reaches =
    ({ id, organizationId }: (typeof agents)[number]) =>
    ({ level }: Permission) =>
      level.kind === 'instance' ||
      level.kind === 'person' ||
      (level.kind === 'agent' && level.agentId === id) ||
      (level.kind === 'organization' && level.organizationId === organizationId)
  return ok(
    new Set(
      agents
        .filter((agent) => answerTo(all.filter(reaches(agent)), {}, {}, 'ask').answer === 'yolo')
        .map(({ id }) => id),
    ),
  )
}

/** Whose answer refused, as the one who called reads it. */
const WHOSE = {
  instance: 'This Wica does',
  organization: 'The organization does',
  person: 'The person does',
  agent: 'The person does',
  program: 'The person does',
} as const satisfies Readonly<Record<Permission['level']['kind'], string>>

/** The answer as the harness takes it, for one a permission gave. */
export function harnessAnswer({ answer, from, byOwner }: Decision): PermissionAnswer {
  const decidedBy = from === null ? 'wica' : 'permissions'
  switch (answer) {
    case 'yolo':
      return { answer: 'allow', decidedBy }
    case 'ask':
      return { answer: 'pending', decidedBy }
    case 'no':
      return {
        answer: 'deny',
        decidedBy,
        reason: byOwner
          ? 'Whoever owns what this uses does not allow it: do without it, and tell the person.'
          : `${from === null ? 'Wica does' : WHOSE[from.level.kind]} not allow this: do without it, or propose the change of permission to the person if they asked for something that needs it.`,
      }
  }
}
