// The merge of two people's changes to one text (ADR 0073), the same for the server and for the page
// that types: what each one wrote stays, whatever the other did meanwhile.

/** Past this many differences, everything between what the two texts share at each end changed. */
const MOST_DIFFERENCES = 1500

/** A run that both lists hold: `length` items from `a` in the first and from `b` in the second. */
type Run = { readonly a: number; readonly b: number; readonly length: number }

/** The runs two lists share, in order, as Myers' shortest edit finds them. */
function sharedRuns(a: readonly string[], b: readonly string[]): Run[] {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++
  const runs: Run[] = []
  if (start > 0) runs.push({ a: 0, b: 0, length: start })
  runs.push(...middleRuns(a.slice(start, a.length - end), b.slice(start, b.length - end), start))
  if (end > 0) runs.push({ a: a.length - end, b: b.length - end, length: end })
  return runs
}

function middleRuns(a: readonly string[], b: readonly string[], offset: number): Run[] {
  if (a.length === 0 || b.length === 0) return []
  const most = Math.min(a.length + b.length, MOST_DIFFERENCES)
  /** The furthest place in `a` on each diagonal, before each number of differences. */
  const trail: Int32Array[] = []
  let reach = new Int32Array(2 * most + 3)
  const at = (diagonal: number) => diagonal + most + 1
  for (let differences = 0; differences <= most; differences++) {
    trail.push(reach.slice())
    for (let k = -differences; k <= differences; k += 2) {
      const down =
        k === -differences || (k !== differences && reach[at(k - 1)]! < reach[at(k + 1)]!)
      let x = down ? reach[at(k + 1)]! : reach[at(k - 1)]! + 1
      let y = x - k
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x++
        y++
      }
      reach[at(k)] = x
      if (x >= a.length && y >= b.length) return walkBack(trail, a.length, b.length, at, offset)
    }
  }
  return []
}

function walkBack(
  trail: readonly Int32Array[],
  aLength: number,
  bLength: number,
  at: (diagonal: number) => number,
  offset: number,
): Run[] {
  const runs: Run[] = []
  let x = aLength
  let y = bLength
  for (let differences = trail.length - 1; differences >= 0; differences--) {
    const reach = trail[differences]!
    const k = x - y
    const down = k === -differences || (k !== differences && reach[at(k - 1)]! < reach[at(k + 1)]!)
    const beforeK = down ? k + 1 : k - 1
    const beforeX = differences === 0 ? 0 : reach[at(beforeK)]!
    const beforeY = differences === 0 ? 0 : beforeX - beforeK
    const from = differences === 0 ? 0 : down ? beforeX : beforeX + 1
    if (x > from) runs.push({ a: from + offset, b: from - k + offset, length: x - from })
    x = beforeX
    y = beforeY
  }
  return runs.toReversed()
}

/** The place in `b` of each item of `a` that both share, `-1` for the others. */
function placesOf(a: readonly string[], b: readonly string[]): Int32Array {
  const places = new Int32Array(a.length).fill(-1)
  for (const run of sharedRuns(a, b))
    for (let i = 0; i < run.length; i++) places[run.a + i] = run.b + i
  return places
}

/**
 * Which items of `base` both changes kept at a place that is sure. An empty line or a space is like
 * any other, so it says where it is only next to an item with words that both kept, or to an end.
 */
function placesSure(
  base: readonly string[],
  inMine: Int32Array,
  inTheirs: Int32Array,
  mineLength: number,
  theirsLength: number,
): boolean[] {
  const kept = (i: number) => inMine[i]! >= 0 && inTheirs[i]! >= 0
  const sure = base.map((item, i) => kept(i) && item.trim() !== '')
  const follows = (i: number, next: number) => {
    const one = i < 0 ? -1 : inMine[i]!
    const other = i < 0 ? -1 : inTheirs[i]!
    const nextOne = next === base.length ? mineLength : inMine[next]!
    const nextOther = next === base.length ? theirsLength : inTheirs[next]!
    return nextOne === one + 1 && nextOther === other + 1
  }
  for (let i = 0; i < base.length; i++)
    if (kept(i) && (i === 0 || sure[i - 1]) && follows(i - 1, i)) sure[i] = true
  for (let i = base.length - 1; i >= 0; i--)
    if (kept(i) && (i === base.length - 1 || sure[i + 1]) && follows(i, i + 1)) sure[i] = true
  return sure
}

/** Merges two changes of `base`; `both` decides where the two changed the same items differently. */
function mergeItems(
  base: readonly string[],
  mine: readonly string[],
  theirs: readonly string[],
  both: (
    base: readonly string[],
    mine: readonly string[],
    theirs: readonly string[],
  ) => readonly string[],
): string[] {
  const inMine = placesOf(base, mine)
  const inTheirs = placesOf(base, theirs)
  const sure = placesSure(base, inMine, inTheirs, mine.length, theirs.length)
  const merged: string[] = []
  let b = 0
  let m = 0
  let t = 0
  const settle = (nextB: number, nextM: number, nextT: number) => {
    const was = base.slice(b, nextB)
    const one = mine.slice(m, nextM)
    const other = theirs.slice(t, nextT)
    if (same(one, was) || same(one, other)) merged.push(...other)
    else if (same(other, was)) merged.push(...one)
    else merged.push(...both(was, one, other))
  }
  for (let i = 0; i < base.length; i++) {
    const inOne = inMine[i]!
    const inOther = inTheirs[i]!
    if (!sure[i]) continue
    settle(i, inOne, inOther)
    merged.push(base[i]!)
    b = i + 1
    m = inOne + 1
    t = inOther + 1
  }
  settle(base.length, mine.length, theirs.length)
  return merged
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, i) => item === b[i])

/** The words, the spaces and the marks of a text, whose join is the text. */
export const wordsOf = (text: string): string[] =>
  text.match(/[\p{L}\p{N}\p{M}_'’]+|[^\S\n]+|\n|[^\p{L}\p{N}\p{M}_'’\s]/gu) ?? []

const WORD_END = /[\p{L}\p{N}\p{M}_'’]$/u
const WORD_START = /^[\p{L}\p{N}\p{M}_'’]/u

/** What the merge gives, and whether both changed the same words, whose two versions then stay. */
export type Merged = { readonly text: string; readonly twice: boolean }

/**
 * The text with what both changed since `was`. Where they changed different words, both changes are
 * made; where they changed the same words, the lines of both stay, `mine` first; where one removed
 * what the other rewrote, what was rewritten stays.
 */
export function mergeTexts(was: string, mine: string, theirs: string): Merged {
  if (mine === was || mine === theirs) return { text: theirs, twice: false }
  if (theirs === was) return { text: mine, twice: false }
  let twice = false
  const lines = mergeItems(
    was.split('\n'),
    mine.split('\n'),
    theirs.split('\n'),
    (base, one, other) => {
      if (one.length === 0) return other
      if (other.length === 0) return one
      // Both wrote lines of their own at the same place: one after the other.
      if (base.every((line) => line.trim() === '')) return [...one, ...other]
      const words = mergeWords(base.join('\n'), one.join('\n'), other.join('\n'))
      if (words !== null) return words.split('\n')
      twice = true
      return [...one, ...other]
    },
  )
  return { text: lines.join('\n'), twice }
}

/** The merge word by word, or `null` when both changed the same words. */
function mergeWords(base: string, mine: string, theirs: string): string | null {
  let clash = false
  const merged = mergeItems(wordsOf(base), wordsOf(mine), wordsOf(theirs), (was, one, other) => {
    if (one.length === 0) return other
    if (other.length === 0) return one
    if (was.some((word) => word.trim() !== '')) {
      clash = true
      return []
    }
    // Both wrote at the same place: one after the other, never glued into one word.
    const glued = WORD_END.test(one.at(-1)!) && WORD_START.test(other[0]!)
    return glued ? [...one, ' ', ...other] : [...one, ...other]
  })
  return clash ? null : merged.join('')
}

/** A piece of a text and what happened to it between two versions. */
export type Piece = { readonly kind: 'same' | 'added' | 'removed'; readonly text: string }

/** What changed from `before` to `after`, word by word, in the order of the text. */
export function changesBetween(before: string, after: string): Piece[] {
  const a = wordsOf(before)
  const b = wordsOf(after)
  const pieces: Piece[] = []
  const add = (kind: Piece['kind'], items: readonly string[]) => {
    if (items.length > 0) pieces.push({ kind, text: items.join('') })
  }
  let fromA = 0
  let fromB = 0
  for (const run of [...sharedRuns(a, b), { a: a.length, b: b.length, length: 0 }]) {
    add('removed', a.slice(fromA, run.a))
    add('added', b.slice(fromB, run.b))
    add('same', b.slice(run.b, run.b + run.length))
    fromA = run.a + run.length
    fromB = run.b + run.length
  }
  return pieces
}

/**
 * Where the place `offset` of `before` is in `after`. A place holds on to the letter before it, as a
 * cursor that types does, or to the one after it, as the start of a passage does.
 */
export function placeAfter(
  before: string,
  after: string,
  offset: number,
  holds: 'before' | 'after' = 'before',
): number {
  if (holds === 'before' && offset === 0) return 0
  const within = (end: number) => (holds === 'before' ? offset <= end : offset < end)
  let old = 0
  let now = 0
  for (const { kind, text } of changesBetween(before, after)) {
    if (kind === 'added') {
      now += text.length
      continue
    }
    if (within(old + text.length)) return kind === 'removed' ? now : now + (offset - old)
    old += text.length
    if (kind === 'same') now += text.length
  }
  return now
}
