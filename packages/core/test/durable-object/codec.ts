// How the tests and the Durable Object in Miniflare exchange the calls of a port and their
// answers: JSON that keeps dates, maps, and `undefined` in the place of an argument.

const DATE = '$date'
const UNDEFINED = '$undefined'
const MAP = '$map'

export function encode(value: unknown): string {
  return JSON.stringify(value, function (this: unknown, key: string, found: unknown) {
    const original = (this as Record<string, unknown>)[key]
    if (original instanceof Date) return { [DATE]: original.toISOString() }
    if (original instanceof Map) return { [MAP]: [...original] }
    if (found === undefined && Array.isArray(this)) return { [UNDEFINED]: true }
    return found
  })
}

export function decode(text: string): unknown {
  return JSON.parse(text, (_key, found: unknown) => {
    if (typeof found === 'object' && found !== null && !Array.isArray(found)) {
      const record = found as Record<string, unknown>
      const keys = Object.keys(record)
      if (keys.length === 1 && typeof record[DATE] === 'string') return new Date(record[DATE])
      if (keys.length === 1 && record[UNDEFINED] === true) return undefined
      if (keys.length === 1 && Array.isArray(record[MAP]))
        return new Map(record[MAP] as [unknown, unknown][])
    }
    return found
  })
}

/** One call of a port inside the object. */
export type Call = {
  /** The port called, or what the object does to its database. */
  readonly target:
    | 'store'
    | 'journal'
    | 'log'
    | 'seen'
    | 'said'
    | 'shelf'
    | 'known'
    | 'rolled-back'
    | 'gone'
  readonly method: string
  readonly args: readonly unknown[]
}

/** What the call gave, or what it threw, and the streams it woke. */
export type Answer = (
  | { readonly value: unknown }
  | {
      readonly threw: { readonly _tag?: string; readonly message: string } & Record<string, unknown>
    }
) & { readonly changed: readonly string[] }
