// Whose words an agent reads in what a service gives it (ADR 0082). A service says whose each name is
// where it shows one, and who wrote each text, and every way an agent calls a service reads them
// through here.

import type { ThingAtLevel } from '../authz/port.ts'
import { isRecord } from './schema.ts'
import { nameOnly } from './words.ts'

export type Whose = {
  /** The person whose thing it is, or whose own name it is; `null` for an organization or Wica. */
  readonly owner: string | null
  /** What someone else must reach, and how far, to have chosen the name too. */
  readonly things?: readonly ThingAtLevel[]
  /** The names, when they are not in `name` nor `title`. */
  readonly fields?: readonly string[]
  /** Whose each name is, by its key, where `value` is a map of names; then `owner` says nothing. */
  readonly each?: Readonly<Record<string, Whose>>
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

const WRITERS = Symbol('who wrote the texts')

/**
 * `value`, which shows a text, with everyone who wrote in it. Where nothing says who did, it is left
 * as it is, and limits nothing.
 */
export const writtenBy = <T extends object>(value: T, writers: readonly string[]): T =>
  writers.length === 0 ? value : { ...value, [WRITERS]: writers }

/** The people other than `person` who wrote in what a service gives. */
export function writersIn(value: unknown, person: string): readonly string[] {
  const found = new Set<string>()
  const look = (it: unknown): void => {
    if (Array.isArray(it)) for (const one of it) look(one)
    if (!isPlain(it)) return
    for (const id of (it as { readonly [WRITERS]?: readonly string[] })[WRITERS] ?? [])
      if (id !== person) found.add(id)
    for (const held of Object.values(it)) look(held)
  }
  look(value)
  return [...found]
}

/** Whoever hosts this Wica, who is not the reader. */
const NOBODY = ''

/** Whose the thing or the person that `value` shows is, when its fields say so. */
function ownerIn(value: Record<string, unknown>): string | null {
  const { owner, id, username, personId } = value
  if (typeof owner === 'string') return owner
  // What an organization has was named by any of its members.
  if (isRecord(owner)) return typeof owner.id === 'string' ? owner.id : NOBODY
  if (typeof personId === 'string') return personId
  return username !== undefined && typeof id === 'string' ? id : null
}

/** Whose the name that `value` shows is, as it says or as its fields do; `null` when nothing does. */
export const whoseIn = (value: object): Whose =>
  whoseOf(value) ?? { owner: isRecord(value) ? ownerIn(value) : null }

/** The things of `person` in `value` whose name someone else may have chosen. */
function thingsIn(value: unknown, person: string): readonly ThingAtLevel[] {
  if (Array.isArray(value)) return value.flatMap((it) => thingsIn(it, person))
  if (!isPlain(value)) return []
  const whose = whoseOf(value)
  return [
    ...[...(whose ? [whose] : []), ...Object.values(whose?.each ?? {})].flatMap((it) =>
      it.owner === person ? (it.things ?? []) : [],
    ),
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
  const isTheirs = ({ owner, things: named = [] }: Whose) =>
    owner !== person || named.some((thing) => open.has(keyOf(thing)))
  const cut = (held: unknown, reads?: string): unknown =>
    typeof held === 'string'
      ? (reads ?? nameOnly(held))
      : Array.isArray(held)
        ? held.map((one) => cut(one))
        : held
  const read = (it: unknown, theirs: boolean): unknown => {
    if (Array.isArray(it)) return it.map((one) => read(one, theirs))
    if (!isPlain(it)) return it
    const whose = whoseOf(it)
    const each = whose?.each
    if (each !== undefined)
      return Object.fromEntries(
        Object.entries(it).map(([key, held]) => [
          key,
          isTheirs(each[key] ?? { owner: null }) ? cut(held) : held,
        ]),
      )
    const owner = ownerIn(it)
    const others =
      whose === undefined ? (owner === null ? theirs : owner !== person) : isTheirs(whose)
    const names = whose?.fields ?? ['name', 'title']
    return Object.fromEntries(
      Object.entries(it).map(([key, held]) => [
        key,
        others && names.includes(key) && (typeof held === 'string' || Array.isArray(held))
          ? cut(held, whose?.reads)
          : read(held, others),
      ]),
    )
  }
  return read(value, false)
}
