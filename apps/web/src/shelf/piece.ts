// The piece of a text the person has open to write in (ADR 0073). It covers whole paragraphs, so that
// what others add to one shows in it, or it is an empty place between two, so that what the person
// writes there is a paragraph of its own. Pure of the page, so that a test can drive it.

import {
  type Block,
  blocksOf,
  followBlocks,
  mergeTexts,
  placeAfter,
  SLOT,
} from '@workers-intelligence-commons/wica-client/merge'

/** Where the open piece starts and ends in the text. */
export type Open = {
  readonly start: number
  readonly end: number
  /** What to choose in it, from its start; `null` while the field itself knows. */
  readonly caret: readonly [number, number] | null
}
export type Written = { readonly text: string; readonly open: Open }

const ENDS_APART = /\n[^\S\n]*\n[^\S\n]*$/u
const STARTS_APART = /^[^\S\n]*\n[^\S\n]*\n/u

/** What is drawn around the open piece: the paragraphs before it, and those after it. */
export function around(text: string, open: Open | null) {
  const blocks = blocksOf(text)
  return {
    before: open === null ? blocks : blocks.filter(({ end }) => end <= open.start),
    after: open === null ? [] : blocks.filter(({ start }) => start >= open.end),
  }
}

/** The text once the open piece says `words`, which stay apart from what is around them. */
export function written(text: string, open: Open, words: string, caret: Open['caret']): Written {
  let before = text.slice(0, open.start)
  let after = text.slice(open.end)
  if (words.trim() !== '') {
    if (before.trim() !== '' && !ENDS_APART.test(before)) before = `${before.trimEnd()}\n\n`
    if (after.trim() !== '' && !STARTS_APART.test(after))
      after = `\n\n${after.replace(/^\s*\n/u, '')}`
  }
  const start = before.length
  return { text: before + words + after, open: { start, end: start + words.length, caret } }
}

/** The text once the empty piece is left, without the hole it made. */
export function closed(text: string, open: Open): string {
  if (text.slice(open.start, open.end).trim() !== '') return text
  const before = text.slice(0, open.start)
  const after = text.slice(open.end)
  const hole =
    open.end > open.start || (/(?:^|\n)$/u.test(before) && /^(?:\n|$)/u.test(after) && text !== '')
  if (!hole) return text
  const [kept, next] = [before.trimEnd(), after.replace(/^\s*\n/u, '')]
  if (next.trim() === '') return kept
  return kept === '' ? next : `${kept}\n\n${next}`
}

/** The open piece joined to the paragraph before it; `null` when there is none. */
export function joined(text: string, open: Open): Written | null {
  const before = around(text, open).before.at(-1)
  if (before === undefined || text.slice(before.end, open.start).trim() !== '') return null
  const caret = before.end - before.start
  const words = text.slice(open.start, open.end)
  const whole = text.slice(before.start, before.end) + words
  return {
    text: text.slice(0, before.start) + whole + text.slice(open.end),
    open: { start: before.start, end: before.start + whole.length, caret: [caret, caret] },
  }
}

const inside = (blocks: readonly Block[], place: number) =>
  blocks.some(({ start, end }) => place >= start && place <= end)

/**
 * Brings what others wrote since `was` into the text, `now` being theirs, and the open piece along.
 * An empty paragraph where the person is about to write is held by a mark while the two merge.
 */
export function brought(
  was: string,
  text: string,
  now: string,
  open: Open | null,
  caret: readonly [number, number] | null,
): { readonly text: string; readonly twice: boolean; readonly open: Open | null } {
  if (open === null) return { ...mergeTexts(was, text, now), open }
  const chosen = caret ?? open.caret ?? [open.end - open.start, open.end - open.start]
  const at = open.start + chosen[1]
  if (inside(blocksOf(text), at) && text.slice(open.start, open.end).trim() !== '') {
    const merged = mergeTexts(was, text, now)
    return { ...merged, open: followed(text, merged.text, open, chosen) }
  }
  // The caret stands in no paragraph.
  const merged = mergeTexts(was, `${text.slice(0, at)}\n\n${SLOT}\n\n${text.slice(at)}`, now)
  const mark = merged.text.indexOf(SLOT)
  const before = merged.text.slice(0, mark).replace(/\n\n$/u, '')
  if (text.slice(open.start, open.end).trim() === '') {
    // The empty place adds nothing to the text until the person writes there.
    const clean = mergeTexts(was, text, now)
    const start = blocksOf(clean.text)[blocksOf(before).length - 1]?.end ?? 0
    return { ...clean, open: { start, end: start, caret: [0, 0] } }
  }
  const after = merged.text.slice(mark + SLOT.length).replace(/^\n\n/u, '')
  const apart = [before, after].some((side) => side.trim() === '')
  const gap = apart || ENDS_APART.test(before) || STARTS_APART.test(after) ? '' : '\n\n'
  const result = before + gap + after
  const image = followed(text, result, open, chosen)
  const start = Math.min(image.start, before.length)
  const end = Math.max(image.end, before.length)
  const place = before.length - start
  return { text: result, twice: merged.twice, open: { start, end, caret: [place, place] } }
}

const source = (text: string, { start, end }: Block) => text.slice(start, end)

/** Where the open piece of `from` is in `to`: over all that its paragraphs became. */
export function followed(
  from: string,
  to: string,
  open: Open,
  caret: readonly [number, number],
): Open {
  const [old, next] = [blocksOf(from), blocksOf(to)]
  const became = followBlocks(
    old.map((block) => source(from, block)),
    next.map((block) => source(to, block)),
  )
  const first = old.findIndex(({ end, start }) => end > open.start && start < open.end)
  const last = old.findLastIndex(({ end, start }) => end > open.start && start < open.end)
  const images = first < 0 ? [] : became.slice(first, last + 1).flat()
  if (images.length === 0) {
    // Its paragraph is gone: what comes next is written between those around it.
    const before = became
      .slice(0, first < 0 ? around(from, open).before.length : first)
      .flat()
      .at(-1)
    const start = before === undefined ? 0 : next[before]!.end
    return { start, end: start, caret: [0, 0] }
  }
  const start = next[Math.min(...images)]!.start
  const end = next[Math.max(...images)]!.end
  const words = from.slice(open.start, open.end)
  const place = (at: number) => Math.min(end - start, placeAfter(words, to.slice(start, end), at))
  return { start, end, caret: [place(caret[0]), place(caret[1])] }
}
