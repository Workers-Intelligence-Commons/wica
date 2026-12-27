// A passage of a text of the shelf that a message comments on (ADR 0073). It is written in the words
// of the message, where the person put it, so that the journal, the model and every copy hold the
// same thing: the name of the text, the exact words, and where they were. A page draws it as a piece
// of paper, and never shows these marks.

import { blocksOf } from './blocks.ts'
import { followBlocks, placeAfter } from './merge.ts'

/** Where words were in a text, as `4:120-168:2/3` writes it. */
export type Place = {
  /** The first version of the text that holds the words. */
  readonly version: number
  readonly start: number
  readonly end: number
  /** Which of the `of` places that say the same words it is, from 1. */
  readonly nth: number
  readonly of: number
}

export type PassageRef = Place & {
  /** The text on the shelf, and its name when the person commented on it. */
  readonly thing: string
  readonly name: string
  /** The paragraph it starts in, from 1. */
  readonly paragraph: number
  readonly words: string
}

/** A stretch of a message: a passage, or none before the first, and what is said after it. */
export type Stretch = { readonly about: PassageRef | null; readonly text: string }

/** The start of each place where `text` says `words`. */
export function placesOfWords(text: string, words: string): number[] {
  const places: number[] = []
  if (words === '') return places
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + words.length))
    places.push(at)
  return places
}

/** The words of `text` from `start` to `end`, without the space around them; `null` for none. */
export function passageIn(
  text: string,
  from: { readonly start: number; readonly end: number },
  of: { readonly thing: string; readonly name: string; readonly version: number },
): PassageRef | null {
  const chosen = text.slice(from.start, from.end)
  const words = chosen.trim()
  if (words === '') return null
  const start = from.start + chosen.indexOf(words)
  const places = placesOfWords(text, words)
  return {
    ...of,
    start,
    end: start + words.length,
    // Words that overlap themselves, such as "- - -", count from where the search meets them.
    nth: Math.max(1, places.filter((at) => at <= start).length),
    of: Math.max(1, places.length),
    paragraph: Math.max(1, blocksOf(text).filter((block) => block.start <= start).length),
    words,
  }
}

const NAMES: readonly (readonly [string, string])[] = [
  ['&', '&amp;'],
  ['"', '&quot;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]
const named = (name: string) =>
  NAMES.reduce((text, [mark, code]) => text.replaceAll(mark, code), name.replaceAll(/\s+/gu, ' '))
const nameOf = (written: string) =>
  NAMES.toReversed().reduce((text, [mark, code]) => text.replaceAll(code, mark), written)

export const placeWritten = ({ version, start, end, nth, of }: Place) =>
  `${version}:${start}-${end}:${nth}/${of}`

const PLACE = String.raw`(\d{1,9}):(\d{1,9})-(\d{1,9}):(\d{1,9})/(\d{1,9})`
const WHOLE_PLACE = new RegExp(`^${PLACE}$`, 'u')

/** Reads what `placeWritten` wrote; `null` for anything else. */
export function readPlace(written: string): Place | null {
  const found = WHOLE_PLACE.exec(written)
  if (found === null) return null
  const [version, start, end, nth, of] = found.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ]
  return end > start && nth >= 1 && nth <= of ? { version, start, end, nth, of } : null
}

const OPENS = new RegExp(
  `<passage from="([^"\\n]*)" thing="([^"\\s]{1,200})" paragraph="(\\d{1,9})" place="(${PLACE})">\\n`,
  'gu',
)
const CLOSES = '\n</passage>'

const passageWritten = (ref: PassageRef) =>
  `<passage from="${named(ref.name)}" thing="${ref.thing}" paragraph="${ref.paragraph}" place="${placeWritten(ref)}">\n${ref.words}${CLOSES}`

/** The words of a message made of `stretches`. */
export const messageOf = (stretches: readonly Stretch[]): string =>
  stretches
    .flatMap(({ about, text }) => [about === null ? '' : passageWritten(about), text.trim()])
    .filter((part) => part !== '')
    .join('\n\n')

/** The stretches of a message; a single one about nothing when it comments on no passage. */
export function stretchesOf(message: string): Stretch[] {
  const stretches: Stretch[] = []
  let about: PassageRef | null = null
  let from = 0
  const said = (to: number) => {
    const text = message.slice(from, to).trim()
    if (about !== null || text !== '') stretches.push({ about, text })
  }
  for (const found of message.matchAll(OPENS)) {
    if (found.index < from) continue
    const place = readPlace(found[4]!)
    if (place === null) continue
    const starts = found.index + found[0].length
    const ends = starts + place.end - place.start
    // The length says where the words end, whatever they hold.
    if (!message.startsWith(CLOSES, ends)) continue
    said(found.index)
    about = {
      ...place,
      name: nameOf(found[1]!),
      thing: found[2]!,
      paragraph: Number(found[3]),
      words: message.slice(starts, ends),
    }
    from = ends + CLOSES.length
  }
  said(message.length)
  return stretches.length === 0 ? [{ about: null, text: '' }] : stretches
}

/** The first words of a passage, on one line. */
export function beginningOf(words: string, most = 60): string {
  const line = words
    .replaceAll(/^[\s>#*+-]+(?:\[[ xX]\]\s*)?|[*_`#]+/gmu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
  if (line.length <= most) return line
  const space = line.lastIndexOf(' ', most)
  return `${line.slice(0, space > most / 2 ? space : most)}…`
}

const retold = (message: string, tell: (ref: PassageRef) => string, between: string) => {
  const stretches = stretchesOf(message)
  if (stretches.every(({ about }) => about === null)) return message
  return stretches
    .flatMap(({ about, text }) => [about === null ? '' : tell(about), text])
    .filter((part) => part !== '')
    .join(between)
}

/** A message in plain words, for a line that has no room to draw a passage. */
export const plainMessage = (message: string): string =>
  retold(message, (ref) => `“${beginningOf(ref.words)}” (${ref.name})`, ' ')

/** A message in Markdown that anyone can read, each passage quoted whole under the name of its text. */
export const quotedMessage = (message: string): string =>
  retold(
    message,
    (ref) =>
      [`**${ref.name}**, paragraph ${ref.paragraph}:`, '', ...ref.words.split('\n')]
        .map((line) => `> ${line}`.trimEnd())
        .join('\n'),
    '\n\n',
  )

export type PassageNow = {
  readonly start: number
  readonly end: number
  /** Whether it no longer says the words that were commented on. */
  readonly changed: boolean
}

const trimmed = (text: string, start: number, end: number): PassageNow | null => {
  if (end <= start) return null
  const words = text.slice(start, end)
  if (words.trim() === '') return null
  const from = start + words.length - words.trimStart().length
  return { start: from, end: start + words.trimEnd().length, changed: true }
}

/** Where `words`, at `start` in `was`, are in `now`, or what they became; `null` once they are gone. */
function followed(was: string, now: string, start: number, words: string): PassageNow | null {
  const same = (at: number) => ({ start: at, end: at + words.length, changed: false })
  // Wherever they went, words that nothing else says are the same ones.
  const there = placesOfWords(now, words)
  if (there.length === 1 && placesOfWords(was, words).length === 1) return same(there[0]!)
  // Its paragraphs are followed first, since another one near it may say almost the same.
  const [old, next] = [blocksOf(was), blocksOf(now)]
  const became = followBlocks(
    old.map((block) => was.slice(block.start, block.end)),
    next.map((block) => now.slice(block.start, block.end)),
  )
  const held = old.flatMap((block, i) =>
    block.start < start + words.length && block.end > start ? [i] : [],
  )
  const images = held.flatMap((i) => became[i]!)
  if (images.length === 0) return null
  const [from, to] = [old[held[0]!]!.start, old[held.at(-1)!]!.end]
  const [first, last] = [next[Math.min(...images)]!.start, next[Math.max(...images)]!.end]
  const inside = within(was.slice(from, to), now.slice(first, last), start - from, words)
  return inside && { ...inside, start: inside.start + first, end: inside.end + first }
}

/** `followed`, in the paragraphs that hold the words. */
function within(was: string, now: string, start: number, words: string): PassageNow | null {
  if (words === was) return { start: 0, end: now.length, changed: now !== was }
  const end = start + words.length
  const from = placeAfter(was, now, start, 'after')
  if (now.startsWith(words, from)) return { start: from, end: from + words.length, changed: false }
  const kept = trimmed(now, from, placeAfter(was, now, end))
  // What replaced it stands between what was around it.
  const around = trimmed(now, placeAfter(was, now, start), placeAfter(was, now, end, 'after'))
  if (kept === null || (around !== null && (kept.end - kept.start) * 3 < words.length))
    return around ?? kept
  return kept
}

/**
 * Where the words of a comment are in `now`, or what they became; `null` once they are gone.
 * `versions` are those the text had since the comment, the first one first: each step tells apart
 * the same words said at several places. Without them, only the same words can be found again.
 */
export function passageNow(
  versions: readonly string[],
  now: string,
  place: Place,
  words: string,
): PassageNow | null {
  const nth = (text: string) => {
    const places = placesOfWords(text, words)
    return places.length === place.of ? places[place.nth - 1] : undefined
  }
  const [first] = versions
  // The first version kept may be a later one than the comment's, where the words stand further.
  let at =
    first !== undefined && first.startsWith(words, place.start) ? place.start : nth(first ?? now)
  if (at === undefined) return null
  if (first === undefined) return { start: at, end: at + words.length, changed: false }
  let was = first
  let said = words
  for (const next of [...versions.slice(1), now]) {
    if (next === was) continue
    const step = followed(was, next, at, said)
    if (step === null) {
      // Gone for a while, words that were alone and are back are the same ones.
      const back = placesOfWords(now, words)
      return place.of === 1 && back.length === 1
        ? { start: back[0]!, end: back[0]! + words.length, changed: false }
        : null
    }
    at = step.start
    said = next.slice(step.start, step.end)
    was = next
  }
  return { start: at, end: at + said.length, changed: said !== words }
}

/** How many versions since a comment are read at most; past them, the oldest are passed over. */
export const FOLLOWED = 30

/**
 * The versions to read to follow a passage commented at `version`, the first one first. Where its
 * own is no longer kept, the next one holds what it said, with words added to it.
 */
export function versionsSince(kept: readonly number[], version: number): number[] {
  const since = kept.filter((it) => it >= version).toSorted((a, b) => a - b)
  return since.length <= FOLLOWED ? since : [since[0]!, ...since.slice(1 - FOLLOWED)]
}
