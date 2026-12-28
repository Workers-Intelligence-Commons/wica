// The answers of the permissions (ADR 0084): what one is, whose calls and what it holds for, and
// which one holds for a call where several do.

import type { ProgramName } from './programs.ts'

/**
 * What an answer lets a call do, the strictest first: `no` refuses it, `ask` has a person agree to
 * it each time, and `yolo` lets it go ahead.
 */
export const ANSWERS = ['no', 'ask', 'yolo'] as const
export type Answer = (typeof ANSWERS)[number]

/** Whose calls an answer holds for. */
export type PermissionLevel =
  | { readonly kind: 'instance' }
  | { readonly kind: 'organization'; readonly organizationId: string }
  | { readonly kind: 'person'; readonly personId: string }
  | { readonly kind: 'agent'; readonly agentId: string }
  /** A program the person connected, by the API key or the client it comes in with. */
  | {
      readonly kind: 'program'
      readonly personId: string
      readonly program: Exclude<ProgramName, { readonly kind: 'unknown' }>
    }

/** What an answer holds for: one service or machine, one action, one action there, or everything. */
export type PermissionTarget = {
  readonly connectorId?: string
  readonly machineId?: string
  readonly action?: string
}

export type Permission = {
  readonly level: PermissionLevel
  readonly on: PermissionTarget
  readonly answer: Answer
}

/** Who calls: a person's Wicamarade, a conversation of theirs without one, or a program. */
export type Asker = {
  readonly personId: string
  /** The organization the conversation spends for; `null` for the person. */
  readonly organizationId: string | null
  readonly agentId?: string
  readonly program?: Extract<PermissionLevel, { readonly kind: 'program' }>['program']
}

/**
 * The answer to a call and the permission it comes from; `null` when nobody set one. `byOwner` when
 * it comes from someone else who owns the service or the machine.
 */
export type Decision = {
  readonly answer: Answer
  readonly from: Permission | null
  readonly byOwner?: true
}

/**
 * Permissions that only hold a call back, as those of whoever owns the service it is on: of them,
 * the most precise one on `on` counts, unless it is a YOLO.
 */
export type Limit = {
  readonly permissions: readonly Permission[]
  readonly on: PermissionTarget
  readonly byOwner?: true
}

/** How precisely a target names a call; 0 when it does not name it. */
function precision(on: PermissionTarget, call: PermissionTarget): number {
  if (on.action !== undefined && on.action !== call.action) return 0
  if (on.connectorId !== undefined && on.connectorId !== call.connectorId) return 0
  if (on.machineId !== undefined && on.machineId !== call.machineId) return 0
  const placed = on.connectorId !== undefined || on.machineId !== undefined
  return 1 + (placed ? 1 : 0) + (on.action === undefined ? 0 : 2)
}

/** The most precise of the permissions that name the call: by what they name, then by whose. */
function mostPrecise(set: readonly Permission[], call: PermissionTarget): Permission | null {
  let best: { readonly it: Permission; readonly rank: number } | null = null
  for (const it of set) {
    const named = precision(it.on, call)
    if (named === 0) continue
    const rank = named * 2 + (it.level.kind === 'person' ? 0 : 1)
    if (best === null || rank > best.rank) best = { it, rank }
  }
  return best?.it ?? null
}

/**
 * The answer to a call. Among a person's own answers, theirs and their Wicamarade's or program's,
 * the most precise one holds, wider or narrower. One of the organization or of the instance holds
 * where they set none, and is never widened by theirs. Where nobody set any, `unset` holds. A YOLO
 * is for Wicamarades: a program goes ahead only by an answer of its own, so that of the instance or
 * of the organization is for it a limit alone. `limits` hold the call back too.
 */
export function answerTo(
  permissions: readonly Permission[],
  asker: Pick<Asker, 'program'>,
  call: PermissionTarget,
  unset: Answer,
  limits: readonly Limit[] = [],
): Decision {
  const at = (...kinds: readonly PermissionLevel['kind'][]) =>
    permissions.filter(({ level }) => kinds.includes(level.kind))
  const own = at('person', 'agent', 'program').filter(
    ({ level, answer }) =>
      asker.program === undefined || level.kind !== 'person' || answer !== 'yolo',
  )
  const above = [at('organization'), at('instance')].map((level) => mostPrecise(level, call))
  const only = limits.map(({ permissions: set, on, byOwner }) => ({
    from: mostPrecise(set, on),
    ...(byOwner ? { byOwner } : {}),
  }))
  const holds = [
    mostPrecise(own, call),
    ...above.filter((it) => asker.program === undefined || it?.answer !== 'yolo'),
  ].map((from) => ({ from }))
  return [...holds, ...only.filter(({ from }) => from?.answer !== 'yolo')].reduce<Decision>(
    (strictest, { from, ...whose }) =>
      from === null ||
      (strictest.from !== null && ANSWERS.indexOf(from.answer) >= ANSWERS.indexOf(strictest.answer))
        ? strictest
        : { answer: from.answer, from, ...whose },
    { answer: unset, from: null },
  )
}

/** Why the answers cannot be read or kept. */
export type PermissionFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
