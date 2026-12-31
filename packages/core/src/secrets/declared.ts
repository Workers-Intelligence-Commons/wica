// The fields a tool declares secret, hidden in what a call sends (ADR 0060). A tool declares a
// field secret in the JSON Schema of its input with `writeOnly`, the keyword JSON Schema gives a
// value that is written and never read back. Wica reads nothing else to decide it. Pure.

import { HIDDEN } from './known.ts'

type Schema = Readonly<Record<string, unknown>>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether `value` holds something to hide: an empty text or nothing at all says nothing. */
const filled = (value: unknown) => value !== undefined && value !== null && value !== ''

/**
 * `input` with the mark in place of every value its tool's `schema` declares secret, at any depth
 * of its objects and lists. A schema that declares nothing, or none at all, leaves it as it is.
 */
export function declaredHidden<A>(input: A, schema: Schema | undefined): A {
  if (schema === undefined) return input
  const hide = (value: unknown, at: unknown): unknown => {
    if (!isRecord(at)) return value
    if (at.writeOnly === true) return filled(value) ? HIDDEN : value
    if (Array.isArray(value) && isRecord(at.items)) return value.map((item) => hide(item, at.items))
    if (!isRecord(value) || !isRecord(at.properties)) return value
    const properties = at.properties
    let changed = false
    const out = Object.fromEntries(
      Object.entries(value).map(([name, held]) => {
        const shown = hide(held, properties[name])
        if (shown !== held) changed = true
        return [name, shown]
      }),
    )
    return changed ? out : value
  }
  return hide(input, schema) as A
}
