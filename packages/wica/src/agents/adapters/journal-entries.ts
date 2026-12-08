// How a journal's items are entries of its sync stream, for both dialects: one entry per item,
// keyed by the item's identifier, holding the item and its place in the journal, since a stream's
// entries come back ordered by key.

import type { Item, Meta } from '@workers-intelligence-commons/harness'
import type { ChangeInput, Entry, Json } from '../../sync/port.ts'

/** The value of an item's entry. Clients order a conversation's items by `seq`. */
export type ItemEntry = { readonly seq: number; readonly item: Item }

/** The changes that add `items` after the `before` items the journal held. */
export const itemChanges = (items: readonly Item[], before: number): ChangeInput[] =>
  items.map((item, i) => ({
    key: item.id,
    value: { seq: before + i + 1, item } as unknown as Json,
  }))

/** The items of a stream's entries, in journal order. */
export const itemsOf = (entries: readonly Entry[]): Item[] =>
  entries
    .map((e) => e.value as unknown as ItemEntry)
    .toSorted((a, b) => a.seq - b.seq)
    .map((e) => e.item)

/** The change that gives the item new metadata, or removes it; `null` when there is no such item. */
export function withMeta(
  entries: readonly Entry[],
  itemId: string,
  meta: Meta | undefined,
): ChangeInput | null {
  const entry = entries.find((e) => e.key === itemId)
  if (entry === undefined) return null
  const { seq, item } = entry.value as unknown as ItemEntry
  const { meta: _old, ...rest } = item
  const changed = (meta === undefined ? rest : { ...rest, meta }) as Item
  return { key: itemId, value: { seq, item: changed } as unknown as Json }
}
