// Searching a conversation's journal by words and by meaning, before and after its compactions,
// since compaction never deletes from the journal. Pure: the vectors come in with the call.

import type { Item, Part } from '@workers-intelligence-commons/harness'

const partsText = (parts: readonly Part[]) =>
  parts.map((p) => (p.type === 'text' ? p.text : `[file ${p.uri}]`)).join('\n')

/** The text a person or the agent reads in an item, or `null` for items with none. */
export function itemText(item: Item): string | null {
  switch (item.kind) {
    case 'message':
    case 'context':
    case 'agent_message':
      return partsText(item.parts)
    case 'text':
      return item.text || null
    case 'reasoning':
      return item.text ?? null
    case 'tool_call':
    case 'function_call':
      return `${item.tool} ${JSON.stringify(item.input ?? null)}`
    case 'tool_result':
      return item.receipt ? null : partsText(item.output)
    case 'tool_outcome':
      return partsText(item.output)
    case 'compacted':
      return item.summary
    default:
      return null
  }
}

const words = (value: string): string[] => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    dot += x * y
    na += x * x
    nb += y * y
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb)
}

export type Hit = {
  readonly id: string
  readonly at: string
  readonly kind: Item['kind']
  readonly text: string
  readonly score: number
}

export type SearchOptions = {
  readonly limit: number
  /** The query's vector and each item's, by item identifier, to rank by meaning as well. */
  readonly meaning?: {
    readonly query: readonly number[]
    readonly items: ReadonlyMap<string, readonly number[]>
  }
  /** Characters of each hit's text returned. */
  readonly snippet?: number
}

/**
 * The items that best match `query`, best first. The word score is the share of the query's words
 * the item holds; the meaning score is the cosine of the two vectors. An item counts when either
 * is positive, and its score is their sum.
 */
export function searchItems(items: readonly Item[], query: string, options: SearchOptions): Hit[] {
  const wanted = [...new Set(words(query))]
  const hits: Hit[] = []
  for (const item of items) {
    const value = itemText(item)
    if (value === null) continue
    const present = new Set(words(value))
    const wordScore =
      wanted.length === 0 ? 0 : wanted.filter((w) => present.has(w)).length / wanted.length
    const vector = options.meaning?.items.get(item.id)
    const meaningScore =
      vector && options.meaning ? Math.max(0, cosine(options.meaning.query, vector)) : 0
    const score = wordScore + meaningScore
    if (score <= 0) continue
    const snippet = options.snippet ?? 500
    hits.push({ id: item.id, at: item.at, kind: item.kind, text: value.slice(0, snippet), score })
  }
  return hits.toSorted((a, b) => b.score - a.score).slice(0, options.limit)
}

/** The items of a journal that can be searched by meaning, with their text. */
export const searchable = (items: readonly Item[]): { id: string; text: string }[] =>
  items.flatMap((item) => {
    const value = itemText(item)
    return value === null ? [] : [{ id: item.id, text: value }]
  })
