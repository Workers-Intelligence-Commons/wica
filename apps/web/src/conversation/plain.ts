// What a call sent or received, as lines a person reads: each field by its name in words, a list
// one thing a line, a date as a date. Tools write for programs, often in JSON, and Wica or the tool
// may have cut it short: what is there is read, and the end is said to be missing. The text as it
// came stays available beside it (`raw`). Pure.

import { dates } from '../language/format.ts'
import { say } from '../language/i18n.ts'
import { toolWords } from './tool-label.ts'

/** One line: the name of a field, its value, or both, under the line it belongs to by `level`. */
export type Line = { readonly name: string | null; readonly value: string; readonly level: number }

export type Plain = {
  readonly lines: readonly Line[]
  /** Whether the end is missing. */
  readonly cut: boolean
  /** The text as it came, when the lines say it in another form; `null` when they are it. */
  readonly raw: string | null
}

const CUT = /\s*\[\d+ characters cut\]\s*$/u
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

type Read = { readonly value: unknown; readonly end: number; readonly cut: boolean }

const STRING = /"(?:[^"\\\n]|\\[^\n])*"?/uy
const BARE = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/uy
const SPACE = /\s*/uy
const WORD = /[a-z-]+/uy

const at = (pattern: RegExp, text: string, from: number): string | null => {
  pattern.lastIndex = from
  return pattern.exec(text)?.[0] ?? null
}

/** The JSON that starts at `from`, as far as it goes when it was cut; `null` when none does. */
function readJson(text: string, from: number, depth = 0): Read | null {
  const skip = (i: number) => i + (at(SPACE, text, i)?.length ?? 0)
  const start = skip(from)
  const first = text[start]
  if (first === '"') {
    const written = at(STRING, text, start) ?? '"'
    const end = start + written.length
    try {
      return { value: JSON.parse(written), end, cut: false }
    } catch {
      // Only the end of the text cuts a string.
      if (end < text.length) return null
      const inside = written.replace(/\\(?:u[\da-fA-F]{0,3})?$/u, '')
      try {
        return { value: `${JSON.parse(`${inside}"`) as string}…`, end, cut: true }
      } catch {
        return null
      }
    }
  }
  if (first !== '{' && first !== '[') {
    const bare = at(BARE, text, start)
    return bare === null
      ? null
      : {
          value: JSON.parse(bare),
          end: start + bare.length,
          cut: start + bare.length === text.length,
        }
  }
  if (depth > 60) return null
  const named = first === '{'
  const close = named ? '}' : ']'
  const fields: [string, unknown][] = []
  const things: unknown[] = []
  const done = (end: number, cut: boolean): Read => ({
    value: named ? Object.fromEntries(fields) : things,
    end,
    cut,
  })
  let i = skip(start + 1)
  if (text[i] === close) return done(i + 1, false)
  while (i < text.length) {
    let name = ''
    if (named) {
      // A name is a string: anything else ends the reading before it goes deeper.
      if (text[i] !== '"') return null
      const key = readJson(text, i, depth + 1)
      if (key === null || typeof key.value !== 'string') return null
      i = skip(key.end)
      if (key.cut || i >= text.length) return done(text.length, true)
      if (text[i] !== ':') return null
      name = key.value
      i = skip(i + 1)
      if (i >= text.length) break
    }
    const read = readJson(text, i, depth + 1)
    if (read === null)
      // A word such as `true`, cut.
      return i + (at(WORD, text, i)?.length ?? 0) === text.length ? done(text.length, true) : null
    if (named) fields.push([name, read.value])
    else things.push(read.value)
    i = skip(read.end)
    if (read.cut && i >= text.length) return done(text.length, true)
    if (text[i] === close) return done(i + 1, false)
    if (text[i] === undefined) break
    if (text[i] !== ',') return null
    i = skip(i + 1)
  }
  return done(text.length, true)
}

/**
 * A text split where it holds JSON: words and values, in order; `null` when it holds none.
 * `cutShort`: its end is known to be missing.
 */
function piecesOf(
  text: string,
  cutShort: boolean,
): { pieces: (string | { value: unknown })[]; cut: boolean } | null {
  const pieces: (string | { value: unknown })[] = []
  let words = ''
  let cut = false
  let found = false
  let i = 0
  while (i < text.length) {
    const open = text.slice(i).search(/[{[]/u)
    if (open === -1) break
    const start = i + open
    const read = readJson(text, start)
    const line = read === null ? '' : text.slice(read.end).split('\n', 1)[0]!
    // `[1]` in a sentence is a reference, not a list.
    const real =
      read !== null &&
      (isObject(read.value)
        ? Object.keys(read.value).length > 0 || (read.cut ? cutShort : text.trim() === '{}')
        : Array.isArray(read.value) &&
          (read.value.some(isObject) ||
            (read.cut ? cutShort : text.slice(0, start).trim() === ''))) &&
      line.trim() === ''
    if (!real) {
      words += text.slice(i, start + 1)
      i = start + 1
      continue
    }
    words += text.slice(i, start)
    if (words.trim() !== '') pieces.push(words.trim())
    words = ''
    pieces.push({ value: read.value })
    cut ||= read.cut
    found = true
    i = read.end
  }
  words += text.slice(i)
  if (words.trim() !== '') pieces.push(words.trim())
  return found ? { pieces, cut } : null
}

const monthName = dates({ month: 'long' })
const DATE = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/u

/** A date as a person writes it, on the clock it was written with. */
function dateWords(text: string): string | null {
  const [, year, month, day, time, zone] = DATE.exec(text) ?? []
  if (year === undefined || Number(month) < 1 || Number(month) > 12) return null
  if (Number(day) < 1 || Number(day) > 31) return null
  const name = monthName(new Date(2026, Number(month) - 1, 1))
  const clock =
    time === undefined
      ? ''
      : `, ${time}${zone === undefined ? '' : zone === 'Z' ? ' UTC' : ` UTC${zone}`}`
  return `${say('steps:date', { day: Number(day), month: name, year })}${clock}`
}

/** The names of what a call gives by its identifier, which nobody reads. */
export type Names = Readonly<Record<string, string>>

/** Who something belongs to, or who may use it, as Wica's services take it (ADR 0004). */
function whoText(v: Readonly<Record<string, unknown>>, names: Names): string | null {
  const of = (id: unknown) =>
    typeof id === 'string' ? (names[id] ?? id) : say('steps:anOrganization')
  switch (v['kind']) {
    case 'person':
      return say('steps:you')
    case 'organization':
      return say('steps:theOrganization', { name: of(v['id']) })
    case 'instance':
      return say('steps:thisWica')
  }
  switch (v['level']) {
    case 'private':
      return say('steps:onlyOwner')
    case 'organization':
      return say('steps:everyoneIn', { name: of(v['organizationId']) })
    case 'instance':
      return say('steps:everyone')
  }
  return null
}

/** The fields whose name in Wica's services says less than words do. */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  get owner() {
    return say('steps:belongsTo')
  },
  get visibility() {
    return say('steps:whoCanUse')
  },
}

/**
 * A value that fits on a line, `null` for one that holds others. `names`, given for what a call
 * sends, also says the identifiers by their names and who owns or may use something in words.
 */
function short(value: unknown, names?: Names): string | null {
  if (value === null || value === undefined) return say('steps:nothing')
  if (typeof value === 'boolean') return say(value ? 'steps:yes' : 'steps:no')
  if (typeof value === 'string') return names?.[value] ?? dateWords(value) ?? value
  if (names !== undefined && isObject(value)) return whoText(value, names)
  return typeof value === 'object' ? null : String(value)
}

const isEmpty = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (isObject(value) && Object.keys(value).length === 0)

/** The value a text holds when it is JSON, and what a content block wraps. */
function unwrapped(value: unknown): unknown {
  if (typeof value === 'string' && /^\s*[[{]/u.test(value)) {
    const read = readJson(value, 0)
    return read !== null && typeof read.value === 'object' && value.slice(read.end).trim() === ''
      ? read.value
      : value
  }
  if (isObject(value) && value['type'] === 'text' && Object.keys(value).length === 2)
    return unwrapped(value['text'])
  return value
}

/** The fields that name a thing, the most telling first. */
const LEADS = ['title', 'name', 'subject', 'label', 'summary']
/** How long a thing of a list may be to fit on one line. */
const ONE_LINE = 160
const LISTED = 80

const leadOf = (thing: Record<string, unknown>) =>
  LEADS.flatMap((lead) => Object.keys(thing).filter((key) => key.toLowerCase() === lead)).find(
    (key) => typeof thing[key] === 'string' && thing[key] !== '',
  )

function linesOf(given: unknown, level: number, keepAll: boolean, names?: Names): Line[] {
  const value = unwrapped(given)
  const one = short(value, names)
  if (one !== null) return [{ name: null, value: one, level }]
  if (Array.isArray(value)) return value.flatMap((thing) => thingLines(thing, level, keepAll))
  return Object.entries(value as object).flatMap(([key, each]) => {
    if (!keepAll && isEmpty(each)) return []
    const name = (names === undefined ? undefined : FIELD_WORDS[key]) ?? capital(toolWords(key))
    const inner = unwrapped(each)
    if (Array.isArray(inner) && inner.length > 0) {
      const all = inner.map((thing) => short(thing, names))
      if (all.every((s) => s !== null && s.length <= LISTED && !s.includes('\n')))
        return [{ name, value: all.join(', '), level }]
    }
    const words = isEmpty(inner) ? say('steps:nothing') : short(inner, names)
    return words === null
      ? [{ name, value: '', level }, ...linesOf(inner, level + 1, keepAll, names)]
      : [{ name, value: words, level }]
  })
}

/** One thing of a list: on one line when it fits, under what names it otherwise. */
function thingLines(given: unknown, level: number, keepAll: boolean): Line[] {
  const thing = unwrapped(given)
  if (Array.isArray(thing)) {
    const all = thing.map((each) => short(each))
    return all.every((s) => s !== null)
      ? [{ name: null, value: all.join(', '), level }]
      : linesOf(thing, level, keepAll)
  }
  if (!isObject(thing)) return linesOf(thing, level, keepAll)
  const lead = leadOf(thing)
  const rest = Object.entries(thing).filter(([key, v]) => key !== lead && (keepAll || !isEmpty(v)))
  const parts = rest.map(([key, v]) => {
    const words = isEmpty(v) ? say('steps:nothing') : short(unwrapped(v))
    return words === null || words.includes('\n')
      ? null
      : say('steps:stepAbout', { step: toolWords(key), subject: words })
  })
  const said = [...(lead === undefined ? [] : [String(thing[lead])]), ...parts]
  if (!parts.includes(null) && said.join(', ').length <= ONE_LINE)
    return [{ name: null, value: said.join(', ') || say('steps:nothing'), level }]
  if (lead === undefined) return linesOf(thing, level, keepAll)
  return [
    { name: String(thing[lead]), value: '', level },
    ...linesOf(Object.fromEntries(rest), level + 1, keepAll),
  ]
}

/** An answer whose only field is its list is that list. */
const listAlone = (value: unknown): unknown => {
  if (!isObject(value)) return value
  const full = Object.values(value).filter((v) => !isEmpty(v))
  return full.length === 1 && Array.isArray(full[0]) ? full[0] : value
}

const laidOut = (value: unknown) => JSON.stringify(value, null, 2) ?? ''

/**
 * What a call was given: every field, since the person may have to judge it, with `names` for the
 * identifiers it gives and who owns or may use what it makes in words.
 */
export function plainSent(input: unknown, names: Names = {}): Plain {
  if (input === undefined || isEmpty(input)) return { lines: [], cut: false, raw: null }
  const raw = laidOut(input)
  return { lines: linesOf(input, 0, true, names), cut: false, raw }
}

/** A text a call gave back. */
export function plainReceived(text: string): Plain {
  const whole = text.trim()
  const body = whole.replace(CUT, '')
  const cutByWica = body !== whole
  const found = piecesOf(body, cutByWica)
  if (found === null)
    return {
      lines: body === '' ? [] : [{ name: null, value: body, level: 0 }],
      cut: cutByWica,
      raw: null,
    }
  const only = found.pieces.length === 1 ? found.pieces[0]! : null
  const raw =
    only !== null && typeof only !== 'string' && !found.cut && !cutByWica
      ? laidOut(only.value)
      : whole
  return {
    lines: found.pieces.flatMap((piece, i) =>
      typeof piece === 'string'
        ? [{ name: null, value: piece, level: 0 }]
        : // Values one after another are the things of a list.
          typeof found.pieces[i - 1] === 'object' || typeof found.pieces[i + 1] === 'object'
          ? linesOf([piece.value], 0, false)
          : linesOf(listAlone(unwrapped(piece.value)), 0, false),
    ),
    cut: cutByWica || found.cut,
    raw,
  }
}

/** The JSON a text starts with, as far as it goes, and what follows it. */
export function startingJson(
  text: string,
): { readonly value: unknown; readonly rest: string } | null {
  const read = readJson(text, 0)
  return read === null ? null : { value: read.value, rest: text.slice(read.end) }
}

/** The lines as one text, for the search of the room. */
export const plainText = (plain: Plain): string =>
  plain.lines
    .map(({ name, value }) =>
      name === null
        ? value
        : value === ''
          ? name
          : say('steps:stepAbout', { step: name, subject: value }),
    )
    .join('\n')
