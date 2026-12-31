// The parts of a note that a person forgets or corrects one at a time (ADR 0111), and what the note
// becomes. Everything is counted in whole lines, so that a change never cuts one, and the spaces
// around what goes stay such that what is left is read as it was. Pure.

/** A part of a note, by its lines, counted from 0. */
export type NotePart = {
  /**
   * `line`: a line of a paragraph whose lines each say something of their own. `table`: the columns
   * of a table, its rows under it. `raw`: what is read whole and corrected as it is written.
   */
  readonly kind: 'heading' | 'item' | 'line' | 'text' | 'table' | 'row' | 'raw'
  readonly from: number
  /** The line after its own last one. */
  readonly to: number
  /** The line after the last one of what is under it, which goes with it. */
  readonly end: number
  /** How many parts it is under. */
  readonly depth: number
  /** How many parts are under it. */
  readonly under: number
  /** What its first line starts with besides its words, such as `- `. */
  readonly lead: string
  /** The columns its other lines are indented by. */
  readonly indent: number
  /** What ends its line besides its words, such as the spaces that break a line. */
  readonly tail: string
}

/** A part that was forgotten, and where it was. */
export type Forgotten = {
  readonly id: string
  readonly kind: NotePart['kind']
  readonly depth: number
  /** The lines that were taken out, and the empty ones that were before and after them. */
  readonly lines: readonly string[]
  readonly before: readonly string[]
  readonly after: readonly string[]
  /** The lines with words that were around it; `null` at an end of the note. */
  readonly previous: string | null
  readonly next: string | null
  /**
   * The line it goes back to: just after a line with words, or 0. Inside another forgotten part
   * (`inside`), it is counted from the start of that one.
   */
  readonly at: number
  readonly inside: string | null
}

export type NoteState = {
  readonly text: string
  readonly forgotten: readonly Forgotten[]
  /**
   * The text before the first passage left it, while nothing else changed: once all are back, in
   * whatever order, it is this one, down to its empty lines.
   */
  readonly whole?: string | undefined
}

const FENCE = /^(`{3,}|~{3,})/u
const HEADING = /^#{1,6}(?=\s|$)/u
const ITEM = /^(?:[-*+]|(\d{1,9})[.)])(?=\s|$)/u
const RULE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/u
const UNDERLINE = /^(?:=+|-+)[ \t]*$/u
const COLUMNS = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/u

const isEmpty = (line: string | undefined) => line === undefined || line.trim() === ''

/** The columns of white space a line starts with; a tab goes to the next multiple of four. */
function indentOf(line: string): number {
  let columns = 0
  for (const character of line) {
    if (character === ' ') columns += 1
    else if (character === '\t') columns += 4 - (columns % 4)
    else break
  }
  return columns
}

/** `line` without its first `columns` columns of white space, as far as it has them. */
function without(line: string, columns: number): string {
  let left = columns
  let at = 0
  while (left > 0 && (line[at] === ' ' || line[at] === '\t')) {
    left -= line[at] === ' ' ? 1 : 4
    at += 1
  }
  return line.slice(at)
}

/** Whether `line`, without its indent, begins something other than the paragraph above it. */
const begins = (line: string) =>
  FENCE.test(line) ||
  HEADING.test(line) ||
  RULE.test(line) ||
  line.startsWith('>') ||
  // An empty item, or a list that starts at another number, goes on with the paragraph.
  /^(?:[-*+]|1[.)])[ \t]+\S/u.test(line)

/**
 * Whether each line of a paragraph says something of its own: none goes on with the sentence of the
 * one above. Lines that may be one sentence cut in several stay together.
 */
const standAlone = (lines: readonly string[]) =>
  lines.length > 1 &&
  lines.slice(1).every((line) => !/^\p{Ll}/u.test(line.trim())) &&
  lines
    .slice(0, -1)
    .every(
      (line) =>
        /(?:[.!?:;…)]|\\| {2})$/u.test(line) || /^[^\s:][^:]{0,40}:(?:\s|\*)/u.test(line.trim()),
    )

/** Reads the parts of `lines` from `from` to `to`, which `base` columns indent, under `depth` others. */
function read(
  lines: readonly string[],
  from: number,
  to: number,
  base: number,
  depth: number,
): NotePart[] {
  const parts: NotePart[] = []
  const bodyAt = (at: number) => without(lines[at]!, base)
  const add = (
    part: Pick<NotePart, 'kind' | 'from' | 'to'> & Partial<NotePart>,
    under: readonly NotePart[] = [],
  ) =>
    parts.push(
      { end: part.to, depth, under: under.length, lead: '', indent: base, tail: '', ...part },
      ...under,
    )
  /** The line after the piece of code that opens at `at`, whose fence the text may never close. */
  const afterCode = (at: number, opens: string, most: number) => {
    for (let i = at + 1; i < most; i++) {
      const line = lines[i]!.trim()
      if (line.startsWith(opens) && FENCE.exec(line)?.[1] === line) return i + 1
    }
    let last = most
    while (last > at + 1 && isEmpty(lines[last - 1])) last -= 1
    return last
  }

  let i = from
  // What some notes say of themselves before their text, between two rules.
  if (depth === 0 && from === 0 && /^---\s*$/u.test(lines[0] ?? '') && /:/u.test(lines[1] ?? '')) {
    const close = lines.findIndex((line, at) => at > 0 && /^---\s*$/u.test(line))
    if (close > 0) {
      add({ kind: 'raw', from: 0, to: close + 1 })
      i = close + 1
    }
  }
  while (i < to) {
    const body = bodyAt(i)
    const line = body.trimStart()
    if (line === '' || (indentOf(body) < 4 && RULE.test(line))) {
      i += 1
      continue
    }
    const deep = indentOf(body) >= 4
    const lead = lines[i]!.slice(0, lines[i]!.length - line.length)

    const fence = deep ? undefined : FENCE.exec(line)?.[1]
    if (fence !== undefined) {
      const after = afterCode(i, fence, to)
      add({ kind: 'raw', from: i, to: after })
      i = after
      continue
    }

    const heading = deep ? undefined : HEADING.exec(line)?.[0]
    if (heading !== undefined) {
      const marks = /^#+[ \t]*/u.exec(line)![0]
      add({ kind: 'heading', from: i, to: i + 1, lead: lead + marks })
      i += 1
      continue
    }

    const item = deep ? undefined : ITEM.exec(line)?.[0]
    if (item !== undefined) {
      const gap = /^[ \t]*/u.exec(line.slice(item.length))![0]
      const words = line.slice(item.length + gap.length)
      // More than four columns of space, or none, count for one, as Markdown reads them.
      const space = words === '' || gap.length > 4 ? ' ' : gap
      const content = indentOf(lines[i]!) + item.length + space.length
      let end = i + 1
      for (let at = i + 1; at < to; at++) {
        if (isEmpty(lines[at])) continue
        const goesOn =
          indentOf(lines[at]!) >= content || (at === end && !begins(lines[at]!.trimStart()))
        // A line right under the words of the item, with no indent of its own, still belongs to it.
        const itemOf = ITEM.test(lines[at]!.trimStart()) && indentOf(lines[at]!) < content
        if (!goesOn || itemOf) break
        end = at + 1
      }
      const opens = FENCE.exec(words)?.[1]
      let own = i + 1
      if (opens !== undefined) own = afterCode(i, opens, end)
      else
        while (own < end && !isEmpty(lines[own])) {
          const next = without(lines[own]!, content)
          if (indentOf(next) < 4 && (begins(next.trimStart()) || ITEM.test(next.trimStart()))) break
          own += 1
        }
      add(
        {
          kind: 'item',
          from: i,
          to: own,
          end,
          lead: lead + item + (gap === '' ? ' ' : gap),
          indent: content,
        },
        read(lines, own, end, content, depth + 1),
      )
      i = end
      continue
    }

    if (!deep && line.includes('|') && i + 1 < to) {
      const columns = bodyAt(i + 1).trim()
      if (columns.includes('-') && columns.includes('|') && COLUMNS.test(columns)) {
        let end = i + 2
        while (end < to && !isEmpty(lines[end]) && !begins(bodyAt(end).trimStart())) end += 1
        const rows = Array.from({ length: end - i - 2 }, (_, n): NotePart => ({
          kind: 'row',
          from: i + 2 + n,
          to: i + 3 + n,
          end: i + 3 + n,
          depth: depth + 1,
          under: 0,
          lead: '',
          indent: base,
          tail: '',
        }))
        add({ kind: 'table', from: i, to: i + 2, end }, rows)
        i = end
        continue
      }
    }

    const quoted = line.startsWith('>')
    let end = i + 1
    let underlined = false
    while (end < to && !isEmpty(lines[end])) {
      const next = bodyAt(end).trimStart()
      if (!quoted && !deep && UNDERLINE.test(next)) {
        end += 1
        underlined = true
        break
      }
      if (begins(next) && !(quoted && next.startsWith('>'))) break
      end += 1
    }
    const own = lines.slice(i, end)
    if (quoted || deep || underlined) add({ kind: 'raw', from: i, to: end })
    else if (standAlone(own))
      own.forEach((each, n) => {
        const start = /^\s*/u.exec(each)![0]
        const tail = /(?:\s*\\|\s*)$/u.exec(each)![0]
        add({ kind: 'line', from: i + n, to: i + n + 1, lead: start, tail })
      })
    else add({ kind: 'text', from: i, to: end, lead })
    i = end
  }
  return parts
}

/** The parts of a note in order, each followed by those under it. */
export const partsOf = (text: string): NotePart[] => {
  const lines = text.split('\n')
  return read(lines, 0, lines.length, 0, 0)
}

const ONE_LINE = new Set<NotePart['kind']>(['heading', 'line', 'row'])

/** The words of a part, without what makes it an item or a heading. */
export function wordsOf(text: string, part: NotePart): string {
  const own = text.split('\n').slice(part.from, part.to)
  // An item without words may end before the space that would follow its mark.
  const first = own[0]!.slice(part.lead.length)
  const words = [first, ...own.slice(1).map((line) => without(line, part.indent))].join('\n')
  return part.tail === '' ? words.trimEnd() : words.slice(0, words.length - part.tail.length)
}

/** A part as Markdown of its own, without the indent of what it is under. */
export function markdownOf(text: string, part: NotePart): string {
  const lines = text.split('\n').slice(part.from, part.to)
  const least = Math.min(...lines.filter((line) => !isEmpty(line)).map(indentOf))
  return lines.map((line) => without(line, least)).join('\n')
}

/** What the cells of a row of a table say. */
export const cellsOf = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||(?<!\\)\|$/gu, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim())

/** The line with words before `at`, and the first one from there; `null` for none. */
function around(lines: readonly string[], at: number) {
  let next = at
  while (next < lines.length && isEmpty(lines[next])) next += 1
  return { previous: lines[at - 1] ?? null, next: lines[next] ?? null, after: next }
}

const longest = (a: readonly string[], b: readonly string[]) => (b.length > a.length ? b : a)
const inList = (line: string) => ITEM.test(line.trimStart())

/** Whether two lines that come to touch need an empty one between them to stay apart. */
function needsSpace(previous: string, next: string, gone: NotePart, sibling: boolean): boolean {
  if (gone.kind === 'line' || gone.kind === 'row') return false
  const [above, under] = [previous.trimStart(), next.trimStart()]
  if (HEADING.test(above) || HEADING.test(under) || FENCE.test(under)) return false
  if (gone.kind !== 'item' || !inList(under)) return true
  // A list that starts at another number than 1 would go on with a paragraph above it.
  return !sibling && !begins(under)
}

/** The note without `part` and what is under it, which `id` then names. */
export function forget(state: NoteState, part: NotePart, id: string): NoteState {
  const lines = state.text.split('\n')
  let at = part.from
  while (at > 0 && isEmpty(lines[at - 1])) at -= 1
  const { previous } = around(lines, at)
  const { next, after } = around(lines, part.end)
  const before = lines.slice(at, part.from)
  const behind = lines.slice(part.end, after)
  const sibling = partsOf(state.text).some(
    (it) => it.kind === 'item' && it.depth === part.depth && it.end === at && it.from < part.from,
  )
  const kept =
    previous === null
      ? []
      : next === null
        ? behind
        : before.length + behind.length === 0 && needsSpace(previous, next, part, sibling)
          ? ['']
          : longest(before, behind)
  const text = [...lines.slice(0, at), ...kept, ...lines.slice(after)].join('\n')
  const gone: Forgotten = {
    id,
    kind: part.kind,
    depth: part.depth,
    lines: lines.slice(part.from, part.end),
    before,
    after: behind,
    previous,
    next,
    at,
    inside: null,
  }
  const shift = after - at - kept.length
  const [first, within, last]: [Forgotten[], Forgotten[], Forgotten[]] = [[], [], []]
  // What was forgotten at its end belongs to it when it was under it, or came before what was.
  const lastUnder = state.forgotten.findLastIndex(
    (it) => it.inside === null && it.at === part.end && it.depth > part.depth,
  )
  for (const [i, it] of state.forgotten.entries())
    if (it.inside !== null) within.push(it)
    else if (it.at <= at) first.push(it)
    // What was under it or between its lines goes with it, and comes back with it.
    else if (it.at < part.end || (it.at === part.end && i <= lastUnder))
      within.push({ ...it, at: it.at - part.from, inside: id })
    else last.push({ ...it, at: it.at === part.end ? at : it.at - shift })
  const whole = state.forgotten.length === 0 ? state.text : state.whole
  return { text, forgotten: [...first, gone, ...within, ...last], whole }
}

/** The note with what `id` names back where it was; the same one when it holds no such place. */
export function putBack(state: NoteState, id: string): NoteState {
  const index = state.forgotten.findIndex((it) => it.id === id && it.inside === null)
  const gone = state.forgotten[index]
  if (gone === undefined) return state
  const lines = state.text.split('\n')
  // An emptied note is one empty line, which is no line of what comes back.
  if (state.text === '') lines.length = 0
  const { previous, next, after } = around(lines, gone.at)
  const run = lines.slice(gone.at, after)
  /** The empty lines beside it: those it had, or enough to stay apart from what is new there. */
  const beside = (had: readonly string[], was: string | null, now: string | null) => {
    if (was === now) return had
    const kept = longest(had, run)
    const apart = kept.length > 0 || now === null || ONE_LINE.has(gone.kind)
    return apart || (gone.kind === 'item' && inList(now)) ? kept : ['']
  }
  const before =
    previous === null && gone.previous !== null ? [] : beside(gone.before, gone.previous, previous)
  const behind = next === null && gone.next !== null ? run : beside(gone.after, gone.next, next)
  const start = gone.at + before.length
  const back = [...before, ...gone.lines, ...behind]
  const text = [...lines.slice(0, gone.at), ...back, ...lines.slice(after)].join('\n')
  const shift = back.length - run.length
  const inner = state.forgotten
    .filter((it) => it.inside === id)
    .map((it) => ({ ...it, at: it.at + start, inside: null }))
  const others = (list: readonly Forgotten[]) => list.filter((it) => it.inside !== id)
  const isLast = state.forgotten.every((it) => it.id === id)
  return {
    text: isLast && state.whole !== undefined ? state.whole : text,
    whole: isLast ? undefined : state.whole,
    forgotten: [
      ...others(state.forgotten.slice(0, index)),
      ...inner,
      ...others(state.forgotten.slice(index + 1)).map((it) =>
        it.inside !== null
          ? it
          : { ...it, at: it.at === gone.at ? start + gone.lines.length : it.at + shift },
      ),
    ],
  }
}

/** The note with `words` in place of those of `part`; `null` when they say nothing. */
export function correct(state: NoteState, part: NotePart, words: string): NoteState | null {
  const written = words.replace(/^(?:[ \t]*\n)+/u, '').trimEnd()
  if (written.trim() === '') return null
  const [first = '', ...rest] = ONE_LINE.has(part.kind)
    ? [written.replaceAll(/\s*\n\s*/gu, ' ')]
    : written.split('\n')
  const lines = state.text.split('\n')
  const own = [
    `${part.lead}${first}${part.tail}`,
    ...rest.map((line) => (isEmpty(line) ? '' : ' '.repeat(part.indent) + line)),
  ]
  const shift = own.length - (part.to - part.from)
  return {
    text: [...lines.slice(0, part.from), ...own, ...lines.slice(part.to)].join('\n'),
    whole: undefined,
    forgotten: state.forgotten.map((it) =>
      it.inside === null && it.at > part.from ? { ...it, at: it.at + shift } : it,
    ),
  }
}

/**
 * What was forgotten in `state`, in `text`, which someone else made of the note meanwhile. A place is
 * the same when the lines around it still touch, once in the note; the others are gone.
 */
export function followed(state: NoteState, text: string): NoteState {
  const old = state.text === '' ? [] : state.text.split('\n')
  const lines = text === '' ? [] : text.split('\n')
  const placed = state.forgotten.flatMap((it): Forgotten[] => {
    if (it.inside !== null) return [it]
    const was = around(old, it.at)
    const places: number[] = []
    for (let at = 0; at <= lines.length; at++) {
      if (at > 0 && isEmpty(lines[at - 1])) continue
      const now = around(lines, at)
      if (now.previous === was.previous && now.next === was.next) places.push(at)
    }
    return places.length === 1 ? [{ ...it, at: places[0]! }] : []
  })
  const there = new Set(placed.map(({ id }) => id))
  const outer = placed.filter(({ inside }) => inside === null).toSorted((a, b) => a.at - b.at)
  const inner = placed.filter(({ inside }) => inside !== null && there.has(inside))
  return { text, forgotten: [...outer, ...inner], whole: undefined }
}

/** The one passage that changes from `was` to `now`, and where it starts. */
export function changeFrom(
  was: string,
  now: string,
): { readonly at: number; readonly old: string; readonly new: string } {
  const most = Math.min(was.length, now.length)
  let at = 0
  while (at < most && was[at] === now[at]) at += 1
  // A character written as two halves is changed whole.
  if (at > 0 && /[\uD800-\uDBFF]/.test(was[at - 1]!)) at -= 1
  let same = 0
  while (same < most - at && was[was.length - 1 - same] === now[now.length - 1 - same]) same += 1
  if (same > 0 && /[\uDC00-\uDFFF]/.test(was[was.length - same]!)) same -= 1
  return { at, old: was.slice(at, was.length - same), new: now.slice(at, now.length - same) }
}
