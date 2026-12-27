// The merge of two people's changes to one text (ADR 0073), the same for the server and for the page
// that types: what each one wrote stays, whatever the other did meanwhile. It goes paragraph by
// paragraph, so that two paragraphs never run into each other, and word by word inside the one that
// both changed.

import { type Block, blocksOf } from './blocks.ts'

export { type Block, blocksOf } from './blocks.ts'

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

/** What the merge gives, and whether two versions of the same words are in it. */
export type Merged = { readonly text: string; readonly twice: boolean }
/** `clash` when both changed the same words, not only wrote alike ones. */
export type MergedTexts = Merged & { readonly clash: boolean }

/** Stands, while two changes are merged, for the empty paragraph the person is about to write in. */
export const SLOT = '\uE000'

/** A text cut in blocks, with what lies before, between and after them. */
type Cut = {
  readonly text: string
  readonly places: readonly Block[]
  readonly blocks: readonly string[]
  readonly gaps: readonly string[]
}

function cut(text: string, places: readonly Block[] = blocksOf(text)): Cut {
  const gaps = [...places.map(({ start }) => start), text.length].map((start, i) =>
    text.slice(places[i - 1]?.end ?? 0, start),
  )
  return { text, places, blocks: places.map(({ start, end }) => text.slice(start, end)), gaps }
}

/** How much of what a text says is in its words, by their letters. */
const weightOf = (words: readonly string[]) =>
  words.reduce((sum, word) => sum + (WORD_END.test(word) ? word.length : 0), 0)

/** From so many letters in a row on, words found again are the same passage and not a chance. */
const PASSAGE = 10

/**
 * For each block of `a`, the blocks of `b` it became: the same one, those that hold a good part of its words
 * or a passage of it, such as several when it was split. Several blocks of `a` became one when they were joined.
 */
export function followBlocks(a: readonly string[], b: readonly string[]): number[][] {
  const became: number[][] = a.map(() => [])
  let fromA = 0
  let fromB = 0
  for (const run of [...sharedRuns(a, b), { a: a.length, b: b.length, length: 0 }]) {
    followChanged(a, b, [fromA, run.a], [fromB, run.b], became)
    for (let i = 0; i < run.length; i++) became[run.a + i]!.push(run.b + i)
    fromA = run.a + run.length
    fromB = run.b + run.length
  }
  return became
}

const sentences = (parts: readonly Part[]) => parts.map(({ text }) => text)

const weights = (blocks: readonly string[]) => blocks.map((block) => weightOf(wordsOf(block)))

function followChanged(
  a: readonly string[],
  b: readonly string[],
  [fromA, toA]: readonly [number, number],
  [fromB, toB]: readonly [number, number],
  became: number[][],
) {
  if (fromA === toA || fromB === toB) return
  // One paragraph in the place of one is that one written again.
  if (toA - fromA === 1 && toB - fromB === 1) {
    if (a[fromA] !== SLOT && b[fromB] !== SLOT) became[fromA]!.push(fromB)
    return
  }
  const [partsA, partsB] = [owned(a.slice(fromA, toA)), owned(b.slice(fromB, toB))]
  const shared = new Map<string, { all: number; most: number }>()
  const share = (i: number, j: number, all: number, most: number) => {
    const pair = `${i} ${j}`
    const sum = shared.get(pair) ?? { all: 0, most: 0 }
    shared.set(pair, { all: sum.all + all, most: Math.max(sum.most, most) })
  }
  // A whole sentence says more surely where a paragraph went than words that come back in many.
  let nextA = 0
  let nextB = 0
  const runs = sharedRuns(sentences(partsA), sentences(partsB))
  for (const run of [...runs, { a: partsA.length, b: partsB.length, length: 0 }]) {
    shareWords(partsA.slice(nextA, run.a), partsB.slice(nextB, run.b), share)
    for (let i = 0; i < run.length; i++) {
      const part = partsA[run.a + i]!
      const weight = weightOf(wordsOf(part.text))
      share(part.of, partsB[run.b + i]!.of, weight, weight)
    }
    nextA = run.a + run.length
    nextB = run.b + run.length
  }
  const [weightsA, weightsB] = [weights(a.slice(fromA, toA)), weights(b.slice(fromB, toB))]
  for (const [pair, { all, most }] of shared) {
    const [i, j] = pair.split(' ').map(Number) as [number, number]
    if (most >= PASSAGE || all * 3 > Math.min(weightsA[i]!, weightsB[j]!))
      became[fromA + i]!.push(fromB + j)
  }
}

/** A sentence, or a line without a point, with no space around it. */
const SENTENCE = /[^\s.!?…](?:[^.!?…\n]*[^\s.!?…])?[.!?…]*|[.!?…]+/gu

/** A sentence, and the block it is in. */
type Part = { readonly text: string; readonly of: number }

const owned = (blocks: readonly string[]): Part[] =>
  blocks.flatMap((block, of) => (block.match(SENTENCE) ?? []).map((text) => ({ text, of })))

/** Tells `share` the words two lists of sentences have in common, by the blocks they are in. */
function shareWords(
  a: readonly Part[],
  b: readonly Part[],
  share: (i: number, j: number, all: number, most: number) => void,
) {
  const words = (parts: readonly Part[]) =>
    parts.flatMap(({ text, of }) => wordsOf(text).map((word) => ({ text: word, of })))
  const [wordsA, wordsB] = [words(a), words(b)]
  const plain = (parts: readonly Part[]) => parts.map(({ text }) => text)
  for (const run of sharedRuns(plain(wordsA), plain(wordsB))) {
    let last = ''
    let row = 0
    for (let i = 0; i < run.length; i++) {
      const [one, other] = [wordsA[run.a + i]!, wordsB[run.b + i]!]
      const weight = weightOf([one.text])
      row = `${one.of} ${other.of}` === last ? row + weight : weight
      last = `${one.of} ${other.of}`
      share(one.of, other.of, weight, row)
    }
  }
}

/** How often a text says each of its sentences, the shortest left out. */
const timesSaid = (text: string) => {
  const times = new Map<string, number>()
  for (const { text: said } of owned([text]))
    if (weightOf(wordsOf(said)) >= PASSAGE) times.set(said, (times.get(said) ?? 0) + 1)
  return times
}

/** Whether a sentence is in `merged` more often than in either change, such as one that was moved. */
function repeats(merged: string, mine: string, theirs: string): boolean {
  const [one, other] = [timesSaid(mine), timesSaid(theirs)]
  return [...timesSaid(merged)].some(
    ([said, times]) => times > Math.max(1, one.get(said) ?? 0, other.get(said) ?? 0),
  )
}

/** The sentences of a text by their words, the shortest left out. */
const passages = (text: string) =>
  new Map(
    [...timesSaid(text).keys()].map((said) => [
      said,
      new Map(wordsOf(said.toLowerCase()).map((word) => [word, weightOf([word])])),
    ]),
  )
type Words = ReadonlyMap<string, number>
const sum = (words: Iterable<number>) => [...words].reduce((all, weight) => all + weight, 0)

/** Whether two sentences share more than `share` of the letters in the words of the shorter one. */
function closeWords(a: Words, b: Words, share: number): boolean {
  const both = sum([...a].filter(([word]) => b.has(word)).map(([, weight]) => weight))
  return both > share * Math.min(sum(a.values()), sum(b.values()))
}

/** Two people often write alike without writing the same thing: only close sentences are versions. */
const CLOSE = 0.75

/** The sentences `text` says and `before` did not, those that replace one of `before` left out. */
export function newSentences(before: string, text: string): string[] {
  const [old, now] = [passages(before), passages(text)]
  const gone = [...old].filter(([said]) => !now.has(said))
  return [...now]
    .filter(
      ([said, words]) => !old.has(said) && !gone.some(([, was]) => closeWords(was, words, CLOSE)),
    )
    .map(([said]) => said)
}

/** The sentences of a text, the shortest left out. */
export const sentencesOf = (text: string): string[] => [...passages(text).keys()]

/** Whether `text` holds a sentence of `ours` and another version of it from `others`. */
export function holdsBoth(
  text: string,
  ours: readonly string[],
  others: readonly string[],
  share = CLOSE,
): boolean {
  if (ours.length === 0 || others.length === 0) return false
  const said = passages(text)
  const wordsIn = (all: readonly string[]) =>
    all.flatMap((it) => (said.has(it) ? [[it, said.get(it)!] as const] : []))
  const rest = wordsIn(others)
  return wordsIn(ours).some(([one, words]) =>
    rest.some(([other, theirs]) => one !== other && closeWords(words, theirs, share)),
  )
}

/** Blocks of `was` that belong together, and the blocks they became on each side, ends left out. */
type Group = {
  readonly was: readonly [number, number]
  readonly mine: readonly [number, number] | null
  readonly theirs: readonly [number, number] | null
}

const reach = (became: number[][]): readonly [number, number] | null => {
  const all = became.flat()
  return all.length === 0 ? null : [Math.min(...all), Math.max(...all) + 1]
}

function groupsOf(length: number, inMine: number[][], inTheirs: number[][]): Group[] {
  // Two blocks that became one on a side go together, with all that lies between them.
  const joined = Array.from({ length }, () => false)
  for (const side of [inMine, inTheirs]) {
    const last = new Map<number, number>()
    side.forEach((became, i) => {
      for (const j of became) {
        const before = last.get(j)
        if (before !== undefined) joined.fill(true, before + 1, i + 1)
        last.set(j, i)
      }
    })
  }
  const groups: Group[] = []
  for (let from = 0; from < length;) {
    let to = from + 1
    while (to < length && joined[to]) to++
    groups.push({
      was: [from, to],
      mine: reach(inMine.slice(from, to)),
      theirs: reach(inTheirs.slice(from, to)),
    })
    from = to
  }
  return groups
}

/**
 * The blocks of a side that no group holds, before each group and after the last. Where a side wrote
 * other blocks in the place of some, each stands about where the one it replaces stood.
 */
function newBlocks(groups: readonly Group[], side: 'mine' | 'theirs', length: number): number[][] {
  const before: number[][] = Array.from({ length: groups.length + 1 }, () => [])
  let from = 0
  let since = 0
  const spread = (to: number, upTo: number) => {
    const many = to - from
    for (let i = 0; i < many; i++)
      before[since + Math.floor((i * (upTo - since)) / many)]!.push(from + i)
  }
  groups.forEach((group, g) => {
    const span = group[side]
    if (span === null) return
    spread(span[0], g)
    from = span[1]
    since = g + 1
  })
  spread(length, groups.length)
  return before
}

/** Whether a side that no longer holds group `g` wrote other blocks about where it stood. */
function wroteAnew(
  groups: readonly Group[],
  side: 'mine' | 'theirs',
  before: readonly number[][],
  g: number,
): boolean {
  let from = g
  while (from > 0 && groups[from - 1]![side] === null) from--
  let to = g
  while (to < groups.length && groups[to]![side] === null) to++
  return before.slice(from, to + 1).some((blocks) => blocks.length > 0)
}

/** A block of the merged text, and the block it is, or ends as, in each of the two changes. */
type Put = {
  readonly text: string
  readonly mine: readonly [number, number] | null
  readonly theirs: readonly [number, number] | null
}

/**
 * The text with what both changed since `was`. Where they changed different paragraphs or different
 * words, both changes are made; where they changed the same words, the paragraph of both stays,
 * `mine` first; where one removed what the other rewrote, what was rewritten stays.
 */
export function mergeTexts(was: string, mine: string, theirs: string): MergedTexts {
  if (mine === was || mine === theirs) return { text: theirs, twice: false, clash: false }
  if (theirs === was) return { text: mine, twice: false, clash: false }
  const merged = mergeUnits(cut(was), cut(mine), cut(theirs), mergeBlock, () => '\n\n')
  const clash = merged.twice || repeats(merged.text, mine, theirs)
  const twice = clash || holdsBoth(merged.text, newSentences(was, mine), newSentences(was, theirs))
  return { text: merged.text, twice, clash }
}

/**
 * Merges two changes of a text cut in units, its paragraphs or their sentences. `mergeOne` merges
 * what both made of the same one, and gives `null` when both versions must stay.
 */
function mergeUnits(
  base: Cut,
  one: Cut,
  other: Cut,
  mergeOne: (was: string, mine: string, theirs: string) => Merged | null,
  gapFor: (around: readonly string[]) => string,
): Merged {
  const groups = groupsOf(
    base.blocks.length,
    followBlocks(base.blocks, one.blocks),
    followBlocks(base.blocks, other.blocks),
  )
  const mineNew = newBlocks(groups, 'mine', one.blocks.length)
  const theirsNew = newBlocks(groups, 'theirs', other.blocks.length)
  const puts: Put[] = []
  let twice = false
  const between = (g: number) => {
    const [ours, others] = [mineNew[g]!, theirsNew[g]!]
    const kept = placesOf(
      ours.map((i) => one.blocks[i]!),
      others.map((i) => other.blocks[i]!),
    )
    // What both wrote alike stands once.
    let next = 0
    ours.forEach((i, at) => {
      const alike = kept[at]!
      for (; next < alike; next++) putTheirs(others[next]!)
      puts.push({
        text: one.blocks[i]!,
        mine: [i, i + 1],
        theirs: alike < 0 ? null : [others[alike]!, others[alike]! + 1],
      })
      if (alike >= 0) next = alike + 1
    })
    for (; next < others.length; next++) putTheirs(others[next]!)
  }
  const putTheirs = (i: number) =>
    puts.push({ text: other.blocks[i]!, mine: null, theirs: [i, i + 1] })

  groups.forEach((group, g) => {
    between(g)
    const wasText = spanOf(base, group.was)
    const [ours, others] = [group.mine, group.theirs]
    if (ours === null && others === null) return
    if (ours === null || others === null) {
      // One removed it: it stays only if the other changed it.
      const side = ours === null ? other : one
      const span = (ours ?? others)!
      const text = spanOf(side, span)
      if (text === wasText) return
      twice ||= wroteAnew(
        groups,
        ours === null ? 'mine' : 'theirs',
        ours === null ? mineNew : theirsNew,
        g,
      )
      puts.push({ text, mine: ours, theirs: others })
      return
    }
    const [oneText, otherText] = [spanOf(one, ours), spanOf(other, others)]
    if (oneText === wasText || oneText === otherText)
      return void puts.push({ text: otherText, mine: ours, theirs: others })
    if (otherText === wasText) return void puts.push({ text: oneText, mine: ours, theirs: others })
    const merged = mergeOne(wasText, oneText, otherText)
    if (merged !== null) {
      twice ||= merged.twice
      return void puts.push({ text: merged.text, mine: ours, theirs: others })
    }
    twice = true
    puts.push({ text: oneText, mine: ours, theirs: null })
    puts.push({ text: otherText, mine: null, theirs: others })
  })
  between(groups.length)
  return { text: joinPuts(puts, base, one, other, gapFor), twice }
}

const spanOf = (it: Cut, [from, to]: readonly [number, number]) =>
  it.text.slice(it.places[from]!.start, it.places[to - 1]!.end)

/** The blocks with the empty lines each side left around them, and one between two others. */
function joinPuts(
  puts: readonly Put[],
  base: Cut,
  one: Cut,
  other: Cut,
  gapFor: (around: readonly string[]) => string,
): string {
  const gap = (before: Put | undefined, after: Put | undefined): string => {
    const on = (it: Cut, side: 'mine' | 'theirs') => {
      const end = before === undefined ? 0 : before[side]?.[1]
      const start = after === undefined ? it.blocks.length : after[side]?.[0]
      return end !== undefined && end === start ? it.gaps[end]! : null
    }
    const [ours, others] = [on(one, 'mine'), on(other, 'theirs')]
    if (ours !== null || others !== null) {
      if (ours === null || others === null) return (ours ?? others)!
      return base.gaps.includes(ours) ? others : ours
    }
    if (before === undefined || after === undefined) return ''
    const sides = [
      [one, 'mine'],
      [other, 'theirs'],
    ] as const
    return gapFor(
      sides.flatMap(([it, side]) => [
        ...(before[side] === null ? [] : [it.gaps[before[side][1]]!]),
        ...(after[side] === null ? [] : [it.gaps[after[side][0]]!]),
      ]),
    )
  }
  let text = gap(undefined, puts[0])
  puts.forEach((it, i) => {
    text += it.text + gap(it, puts[i + 1])
  })
  return text
}

const ITEM = /^\s*(?:[-*+]|\d+[.)])\s|^\s*\|/u

/**
 * Merges what both made of one paragraph; `null` when both changed the same words, unless these are
 * whole items of a list or rows of a table, whose two versions then follow each other in it.
 */
function mergeBlock(base: string, mine: string, theirs: string): Merged | null {
  // One of them joined or split it: its sentences say where it went.
  if ([base, mine, theirs].some((text) => PARTED.test(text)))
    return mergeSentences(base, mine, theirs)
  let twice = false
  let clash = false
  const lines = mergeItems(
    base.split('\n'),
    mine.split('\n'),
    theirs.split('\n'),
    (was, one, other) => {
      if (one.length === 0) return other
      if (other.length === 0) return one
      if (was.length === 0) return [...one, ...other]
      const words = mergeWords(was.join('\n'), one.join('\n'), other.join('\n'))
      if (words !== null) return words.split('\n')
      if (![...was, ...one, ...other].every((line) => ITEM.test(line))) clash = true
      twice = true
      return [...one, ...other]
    },
  )
  return clash ? mergeSentences(base, mine, theirs) : { text: lines.join('\n'), twice }
}

const PARTED = /\n[^\S\n]*\n/u

const cutIn = (text: string) =>
  cut(
    text,
    [...text.matchAll(SENTENCE)].map((it) => ({ start: it.index, end: it.index + it[0].length })),
  )

/** Merges sentence by sentence; `null` when both changed the same words of one. */
function mergeSentences(base: string, mine: string, theirs: string): Merged | null {
  const [was, one, other] = [cutIn(base), cutIn(mine), cutIn(theirs)]
  // Two paragraphs written anew in the place of one have nothing to share.
  const holds = (it: Cut) => followBlocks(was.blocks, it.blocks).some((became) => became.length > 0)
  if (!holds(one) || !holds(other)) return null
  let clash = false
  const merged = mergeUnits(
    was,
    one,
    other,
    (before, ours, others) => {
      const words = mergeWords(before, ours, others)
      clash ||= words === null
      return words === null ? null : { text: words, twice: false }
    },
    (around) => (around.some((gap) => PARTED.test(gap)) ? '\n\n' : ' '),
  )
  return clash ? null : merged
}

const apart = (words: readonly string[], at: number) => words.at(at) === '\n'

const blank = (words: readonly string[]) => words.every((word) => word.trim() === '')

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
    // Both wrote at the same place: one after the other. What goes on with a paragraph stays next to
    // it, and what stands in a paragraph of its own stays apart.
    const otherFirst = (apart(one, 0) && !apart(other, 0)) || (apart(other, -1) && !apart(one, -1))
    // A space where the other ended the paragraph has nothing left to part.
    if (blank(one) && other.includes('\n')) return other
    if (blank(other) && one.includes('\n')) return one
    const [first, last] = otherFirst ? [other, one] : [one, other]
    const glued = /\S$/u.test(first.at(-1)!) && WORD_START.test(last[0]!)
    return glued ? [...first, ' ', ...last] : [...first, ...last]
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
