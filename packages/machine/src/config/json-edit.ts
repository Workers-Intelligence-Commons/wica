// Adds a value to a list of a JSON text, or sets one of its keys, while keeping the rest of the text as it was written: its
// order, its spacing and its indentation (ADR 0048). Only what is added is new.

type Span = { readonly start: number; readonly end: number }
type JsonNode =
  | (Span & { readonly kind: 'object'; readonly members: readonly Member[] })
  | (Span & { readonly kind: 'array'; readonly items: readonly JsonNode[] })
  | (Span & { readonly kind: 'scalar'; readonly value: unknown })
type Member = { readonly key: string; readonly keyStart: number; readonly value: JsonNode }

class Unreadable extends Error {}

/** The JSON value of `text` with where each part starts and ends. */
function parse(text: string): JsonNode {
  let at = 0
  const space = () => {
    while (at < text.length && ' \t\n\r'.includes(text[at] as string)) at++
  }
  const value = (): JsonNode => {
    space()
    const start = at
    const c = text[at]
    if (c === '{') {
      at++
      const members: Member[] = []
      space()
      if (text[at] === '}') return { kind: 'object', start, end: ++at, members }
      for (;;) {
        space()
        const keyStart = at
        const key = scalar()
        if (key.kind !== 'scalar' || typeof key.value !== 'string')
          throw new Unreadable('a key is not text')
        space()
        if (text[at++] !== ':') throw new Unreadable('a key has no value')
        members.push({ key: key.value, keyStart, value: value() })
        space()
        const next = text[at++]
        if (next === '}') return { kind: 'object', start, end: at, members }
        if (next !== ',') throw new Unreadable('an object is not closed')
      }
    }
    if (c === '[') {
      at++
      const items: JsonNode[] = []
      space()
      if (text[at] === ']') return { kind: 'array', start, end: ++at, items }
      for (;;) {
        items.push(value())
        space()
        const next = text[at++]
        if (next === ']') return { kind: 'array', start, end: at, items }
        if (next !== ',') throw new Unreadable('a list is not closed')
      }
    }
    return scalar()
  }
  const scalar = (): Extract<JsonNode, { kind: 'scalar' }> => {
    const start = at
    const match =
      text[at] === '"'
        ? /^"(?:[^"\\]|\\.)*"/.exec(text.slice(at))
        : /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(at))
    if (match === null) throw new Unreadable('not JSON')
    at += match[0].length
    let read: unknown
    try {
      // JSON.parse refuses what the pattern lets through, such as a raw line break in a string.
      read = JSON.parse(match[0])
    } catch {
      throw new Unreadable('not JSON')
    }
    return { kind: 'scalar', start, end: at, value: read }
  }
  const root = value()
  space()
  if (at !== text.length) throw new Unreadable('text after the JSON value')
  return root
}

/** The whitespace that starts the line holding `position`. */
function indentAt(text: string, position: number): string {
  const lineStart = text.lastIndexOf('\n', position - 1) + 1
  return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? ''
}

/** The text's unit of indentation, from its first indented line; two spaces when it has none. */
const unitOf = (text: string) => /\n([ \t]+)\S/.exec(text)?.[1] ?? '  '

/** `value` as JSON, on several lines at `indent` when the text it goes in uses several lines. */
function written(value: unknown, multiline: boolean, unit: string, indent: string): string {
  return multiline
    ? JSON.stringify(value, null, unit).replaceAll('\n', `\n${indent}`)
    : JSON.stringify(value)
}

/** `[ value ]` nested under the keys of `path`: what a missing part of the path becomes. */
const nested = (path: readonly string[], value: unknown): unknown =>
  path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), [value])

const replace = (text: string, span: Span, by: string) =>
  text.slice(0, span.start) + by + text.slice(span.end)
const insert = (text: string, at: number, what: string) => text.slice(0, at) + what + text.slice(at)

/**
 * `text` with `value` added at the end of the list at `path`, creating the missing keys. A list
 * that already holds an equal value is left as it is. `text` `null` is a file that does not exist
 * yet. Throws when the text is not a JSON object, or a key of `path` holds something else.
 */
export function addToList(text: string | null, path: readonly string[], value: unknown): string {
  if (text === null || text.trim() === '')
    return `${JSON.stringify(nested(path, value), null, 2)}\n`
  const multiline = text.trim().includes('\n')
  const unit = unitOf(text)
  let node = parse(text)
  for (const [i, key] of path.entries()) {
    if (node.kind !== 'object')
      throw new Unreadable(`${path.slice(0, i).join('.')} is not an object`)
    // A key written twice is read from its last copy, as JSON.parse reads it, so the rule goes there.
    const member = node.members.findLast((m) => m.key === key)
    if (member) {
      node = member.value
      continue
    }
    const entry = (indent: string) =>
      `${JSON.stringify(key)}: ${written(nested(path.slice(i + 1), value), multiline, unit, indent)}`
    const last = node.members.at(-1)
    if (last === undefined) {
      const indent = indentAt(text, node.start)
      const inner = multiline
        ? `{\n${indent}${unit}${entry(indent + unit)}\n${indent}}`
        : `{${entry('')}}`
      return replace(text, node, inner)
    }
    const first = node.members[0] as Member
    const before = text.slice(node.start + 1, first.keyStart)
    const separator = before.includes('\n') ? before : ' '
    return insert(text, last.value.end, `,${separator}${entry(indentAt(text, first.keyStart))}`)
  }
  if (node.kind !== 'array') throw new Unreadable(`${path.join('.')} is not a list`)
  const json = JSON.stringify(value)
  if (node.items.some((item) => sameJson(text.slice(item.start, item.end), value))) return text
  const last = node.items.at(-1)
  if (last === undefined) return replace(text, node, `[${json}]`)
  const second = node.items[1]
  const first = node.items[0] as JsonNode
  const separator =
    second === undefined
      ? text.slice(node.start + 1, first.start).includes('\n')
        ? `,${text.slice(node.start + 1, first.start)}`
        : ', '
      : text.slice(first.end, second.start)
  return insert(text, last.end, `${separator}${json}`)
}

/**
 * `text` with its top-level `key` holding `value`, added at the end when it is missing. `text`
 * `null` is a file that does not exist yet. Throws when the text is not a JSON object.
 */
export function setKey(text: string | null, key: string, value: unknown): string {
  if (text === null || text.trim() === '') return `${JSON.stringify({ [key]: value }, null, 2)}\n`
  const multiline = text.trim().includes('\n')
  const unit = unitOf(text)
  const root = parse(text)
  if (root.kind !== 'object') throw new Unreadable('the text is not an object')
  // A key written twice is read from its last copy, as JSON.parse reads it.
  const member = root.members.findLast((m) => m.key === key)
  if (member)
    return replace(
      text,
      member.value,
      written(value, multiline, unit, indentAt(text, member.keyStart)),
    )
  const last = root.members.at(-1)
  if (last === undefined) return `${JSON.stringify({ [key]: value }, null, unit)}\n`
  const first = root.members[0] as Member
  const before = text.slice(root.start + 1, first.keyStart)
  const indent = indentAt(text, first.keyStart)
  return insert(
    text,
    last.value.end,
    `,${before.includes('\n') ? before : ' '}${JSON.stringify(key)}: ${written(value, multiline, unit, indent)}`,
  )
}

const sameJson = (text: string, value: unknown) =>
  JSON.stringify(JSON.parse(text)) === JSON.stringify(value)

export { Unreadable as SettingsTextUnreadable }
