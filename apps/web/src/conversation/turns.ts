// How the entries of a conversation are laid out (the wica-interface skill, "The live line, and
// tools as icons"): the calls of tools and the reasoning never show inline. Once a piece of work
// is over, its calls gather as one icon per kind under its last reply, with a count, and its
// reasoning behind one more icon; while it goes on, the live line alone says what happens, with
// the reasoning so far behind an icon of its own.
// Everything before the newest piece of work steps back. Pure, like the view it reads.

import type { IconName } from '@workers-intelligence-commons/icons'
import { toolKind, toolLabel } from './tool-label.ts'
import type { Entry } from './view.ts'

/** The calls of one kind on a finished reply. */
export type ToolGroup = {
  readonly key: string
  readonly icon: IconName
  /** What each call did, in order, as the icon's tooltip lists them. */
  readonly labels: readonly string[]
  /** How many of them failed or were refused. */
  readonly failed: number
}

/** What a finished piece of work keeps behind icons. */
export type Footer = {
  readonly tools: readonly ToolGroup[]
  readonly reasoning: readonly string[]
}

export type Shown =
  /**
   * `past`: the entry belongs to an earlier piece of work, which steps back. `continued`: a reply
   * that follows another reply of the same piece of work, so it does not sign again. `midway`: a
   * reply that another one of the same piece follows, whose actions wait for a hover or a focus.
   */
  | {
      readonly kind: 'entry'
      readonly entry: Entry
      readonly footer: Footer | null
      readonly past: boolean
      readonly continued: boolean
      readonly midway: boolean
    }
  /** The icons of a piece of work that ended without a reply, such as on a failure. */
  | {
      readonly kind: 'footer'
      readonly key: string
      readonly footer: Footer
      readonly past: boolean
    }

/** Whether an entry is a reply of the Wicamarade. */
const reply = (entry: Entry | undefined) => entry?.type === 'assistant'

/** The entries that start a piece of work: what the person, another agent or Wica sent. */
const starts = (entry: Entry) =>
  entry.type === 'person' || entry.type === 'agent' || entry.type === 'wake'

/** The calls and reasoning of a piece of work, gathered by kind in the order they first came. */
function footerOf(entries: readonly Entry[]): Footer | null {
  const groups = new Map<string, { icon: IconName; labels: string[]; failed: number }>()
  const reasoning: string[] = []
  for (const entry of entries) {
    if (entry.type === 'reasoning') reasoning.push(entry.text)
    if (entry.type !== 'tool') continue
    const { key, icon } = toolKind(entry.tool)
    const group = groups.get(key) ?? { icon, labels: [], failed: 0 }
    group.labels.push(toolLabel(entry.tool))
    if (entry.state === 'error') group.failed += 1
    groups.set(key, group)
  }
  if (groups.size === 0 && reasoning.length === 0) return null
  return { tools: [...groups].map(([key, group]) => ({ key, ...group })), reasoning }
}

/**
 * The entries to show, in order. `working`: the newest piece of work goes on, so its calls and
 * reasoning wait for its end.
 */
export function shownEntries(entries: readonly Entry[], working: boolean): Shown[] {
  // The pieces of work, each from what started it to the next start.
  const pieces: Entry[][] = []
  for (const entry of entries) {
    if (starts(entry) || pieces.length === 0) pieces.push([])
    pieces.at(-1)!.push(entry)
  }
  const shown: Shown[] = []
  pieces.forEach((piece, index) => {
    const newest = index === pieces.length - 1
    const past = !newest
    const footer = newest && working ? null : footerOf(piece)
    const kept = piece.filter((e) => e.type !== 'tool' && e.type !== 'reasoning')
    const lastReply = kept.findLastIndex((e) => e.type === 'assistant' && !e.streaming)
    kept.forEach((entry, i) =>
      shown.push({
        kind: 'entry',
        entry,
        footer: i === lastReply ? footer : null,
        past,
        continued: reply(entry) && reply(kept[i - 1]),
        midway: reply(entry) && reply(kept[i + 1]),
      }),
    )
    if (footer !== null && lastReply === -1)
      shown.push({ kind: 'footer', key: `footer:${piece[0]!.key}`, footer, past })
  })
  return shown
}

/**
 * The reasoning of the piece of work that goes on, oldest first, which the live line keeps behind
 * an icon until the piece ends and its reply holds it; empty when nothing goes on.
 */
export function runningReasoning(entries: readonly Entry[], working: boolean): string[] {
  if (!working) return []
  const start = entries.findLastIndex(starts)
  return entries.slice(Math.max(0, start)).flatMap((e) => (e.type === 'reasoning' ? [e.text] : []))
}

/** The tooltip of a group of calls: what they did, the same calls counted once. */
export function groupTip(group: ToolGroup): string {
  const counts = new Map<string, number>()
  for (const label of group.labels) counts.set(label, (counts.get(label) ?? 0) + 1)
  const lines = [...counts].map(([label, n]) => (n === 1 ? label : `${label} (${n} times)`))
  if (group.failed > 0) lines.push(group.failed === 1 ? 'One failed' : `${group.failed} failed`)
  return lines.join('. ')
}
