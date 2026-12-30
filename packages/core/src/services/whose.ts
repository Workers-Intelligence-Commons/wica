// The names an agent reads in what a service gives it (ADR 0082). A service says whose each name is
// where it shows one, and every way an agent calls a service reads them through here.

import type { ThingAtLevel } from '../authz/port.ts'
import { isRecord } from './schema.ts'
import { nameOnly } from './words.ts'

type Whose = {
  /** The person whose thing it is, or whose own name it is; `null` for an organization or Wica. */
  readonly owner: string | null
  /** What someone else must reach, and how far, to have chosen the name too. */
  readonly things?: readonly ThingAtLevel[]
  /** The names, when they are not in `name` nor `title`. */
  readonly fields?: readonly string[]
  /** What is read in place of the names, when their first words alone would not do. */
  readonly reads?: string
}

/** A symbol, so that it is in nothing that leaves as JSON. */
const WHOSE = Symbol('whose the names are')

/** `value`, which shows names, with whose they are. */
export const chosenBy = <T extends object>(value: T, whose: Whose): T => ({
  ...value,
  [WHOSE]: whose,
})

const whoseOf = (value: object) => (value as { readonly [WHOSE]?: Whose })[WHOSE]

export const keyOf = ({ kind, id, level }: ThingAtLevel) => `${kind}/${id}/${level}`

const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value)) return false
  const made: unknown = Object.getPrototypeOf(value)
  return made === Object.prototype || made === null
}

/** Whose the thing or the person that `value` shows is, when its fields say so. */
function ownerIn(value: Record<string, unknown>): string | null {
  const { owner, id, username } = value
  if (typeof owner === 'string') return owner
  // What an organization has was named by any of its members.
  if (isRecord(owner)) return typeof owner.id === 'string' ? owner.id : null
  return username !== undefined && typeof id === 'string' ? id : null
}

/** The things of `person` in `value` whose name someone else may have chosen. */
function thingsIn(value: unknown, person: string): readonly ThingAtLevel[] {
  if (Array.isArray(value)) return value.flatMap((it) => thingsIn(it, person))
  if (!isPlain(value)) return []
  const whose = whoseOf(value)
  return [
    ...(whose?.owner === person ? (whose.things ?? []) : []),
    ...Object.values(value).flatMap((held) => thingsIn(held, person)),
  ]
}

/**
 * What a service gives an agent of `person`, where the names others chose, or may have chosen, are
 * only names. The agent names each thing by its identifier.
 */
export async function namesOfOthers(
  value: unknown,
  person: string,
  /** Which of these things, by `keyOf`, someone else than their owner reaches that far. */
  reached: (things: readonly ThingAtLevel[], owner: string) => Promise<ReadonlySet<string>>,
): Promise<unknown> {
  const things = thingsIn(value, person)
  const open = things.length === 0 ? new Set<string>() : await reached(things, person)
  const read = (it: unknown, theirs: boolean): unknown => {
    if (Array.isArray(it)) return it.map((one) => read(one, theirs))
    if (!isPlain(it)) return it
    const whose = whoseOf(it)
    const owner = whose === undefined ? ownerIn(it) : whose.owner
    const others =
      whose === undefined
        ? owner === null
          ? theirs
          : owner !== person
        : owner !== person || (whose.things ?? []).some((thing) => open.has(keyOf(thing)))
    const names = whose?.fields ?? ['name', 'title']
    return Object.fromEntries(
      Object.entries(it).map(([key, held]) => [
        key,
        others && names.includes(key) && typeof held === 'string'
          ? (whose?.reads ?? nameOnly(held))
          : read(held, others),
      ]),
    )
  }
  return read(value, false)
}
