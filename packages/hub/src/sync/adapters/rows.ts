// What both storage adapters of the log do the same way: how values are stored and read back.
import type { Change, Entry, Json, ReadAfter } from '../port.ts'

export const encode = (value: Json): string => JSON.stringify(value)

export const toChange = (row: { position: number; key: string; value: string | null }): Change =>
  row.value === null
    ? { position: row.position, key: row.key, op: 'delete' }
    : { position: row.position, key: row.key, op: 'put', value: JSON.parse(row.value) as Json }

/** Entries ordered by key code units, the same on every database whatever its collation. */
export const toEntries = (rows: readonly { key: string; value: string }[]): Entry[] =>
  rows
    .map((row) => ({ key: row.key, value: JSON.parse(row.value) as Json }))
    .toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

/**
 * What a read after `after` returns, from the stream's row and the changes read after it. A trim
 * between the two reads shows as changes that do not start right after `after`: the reader reloads.
 */
export function readAfter(
  stream: { head: number; floor: number } | undefined,
  after: number,
  rows: readonly { position: number; key: string; value: string | null }[],
): ReadAfter {
  const head = stream?.head ?? 0
  const floor = stream?.floor ?? 0
  if (after < floor || after > head) return { kind: 'reload' }
  const first = rows[0]
  if (first === undefined) return { kind: 'changes', changes: [], head }
  if (first.position !== after + 1) return { kind: 'reload' }
  const changes = rows.map(toChange)
  return { kind: 'changes', changes, head: Math.max(head, changes.at(-1)?.position ?? head) }
}
