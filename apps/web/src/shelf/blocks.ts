// The blocks of a Markdown text, which the person changes one at a time in place: the rest stays
// drawn as it reads. A block is a run of lines with no empty line between them, or a fenced piece of
// code whole. Every place is a place of the text itself, so what is not touched stays as written.

export type Block = { readonly start: number; readonly end: number }

const FENCE = /^ {0,3}(`{3,}|~{3,})/u

/** The blocks of `text`, in order. */
export function blocksOf(text: string): Block[] {
  const blocks: Block[] = []
  let start: number | null = null
  let end = 0
  let fence: string | null = null
  let at = 0
  for (const line of text.split('\n')) {
    const mark = FENCE.exec(line)?.[1]
    if (fence !== null) {
      end = at + line.length
      if (mark?.startsWith(fence) && line.trim() === mark) fence = null
    } else if (line.trim() === '') {
      if (start !== null) blocks.push({ start, end })
      start = null
    } else {
      start ??= at
      end = at + line.length
      if (mark !== undefined) fence = mark
    }
    at += line.length + 1
  }
  if (start !== null) blocks.push({ start, end })
  return blocks
}

/** A text and where the cursor stands in it. */
export type Typed = { readonly text: string; readonly caret: number }

const ITEM = /^(\s*)(?:([-*+])|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?/u

/**
 * What Enter writes at `caret` of a block: a new item in a list, whose empty item ends the list, a
 * new line in code or a table, and a new paragraph anywhere else.
 */
export function enterAt(block: string, from: number, to = from): Typed {
  const before = block.slice(0, from)
  const after = block.slice(to)
  const lineStart = before.lastIndexOf('\n') + 1
  const line = before.slice(lineStart)
  const put = (words: string): Typed => ({
    text: before + words + after,
    caret: from + words.length,
  })
  if (FENCE.test(block) || line.trimStart().startsWith('|')) return put('\n')
  const item = ITEM.exec(line)
  if (item === null) return put('\n\n')
  const [mark, indent, bullet, number, dot, space, task] = item
  if (line.length === mark.length && after.split('\n')[0]!.trim() === '') {
    const kept = before.slice(0, lineStart).trimEnd()
    const gap = kept === '' ? '' : '\n\n'
    return { text: kept + gap + after.trimStart(), caret: kept.length + gap.length }
  }
  const next = bullet ?? `${Number(number) + 1}${dot}`
  return put(`\n${indent}${next}${space}${task === undefined ? '' : '[ ] '}`)
}

/** Puts `mark` around the words chosen, or takes it away when it is there already. */
export function wrapped(
  block: string,
  from: number,
  to: number,
  mark: string,
): { readonly text: string; readonly from: number; readonly to: number } {
  const size = mark.length
  if (block.slice(from - size, from) === mark && block.slice(to, to + size) === mark)
    return {
      text: block.slice(0, from - size) + block.slice(from, to) + block.slice(to + size),
      from: from - size,
      to: to - size,
    }
  return {
    text: block.slice(0, from) + mark + block.slice(from, to) + mark + block.slice(to),
    from: from + size,
    to: to + size,
  }
}

export type LineKind = 'title' | 'list' | 'tasks'
const MARKS = { title: '## ', list: '- ', tasks: '- [ ] ' } as const
const ANY_MARK = /^(\s*)(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/u
const IS = {
  title: /^\s*#{1,6}\s/u,
  tasks: /^\s*[-*+]\s+\[[ xX]\]\s/u,
  list: /^\s*[-*+]\s+(?!\[[ xX]\]\s)/u,
} as const

/** Makes the lines from `from` to `to` of a block titles, a list or things to do, or plain again. */
export function marked(block: string, from: number, to: number, kind: LineKind): Typed {
  const first = block.lastIndexOf('\n', from - 1) + 1
  const next = block.indexOf('\n', to)
  const last = next === -1 ? block.length : next
  const lines = block.slice(first, last).split('\n')
  const written = lines.filter((line) => line.trim() !== '' || lines.length === 1)
  const off = written.every((line) => IS[kind].test(line))
  const changed = lines
    .map((line) => {
      if (line.trim() === '' && lines.length > 1) return line
      const bare = line.replace(ANY_MARK, '$1')
      return off ? bare : MARKS[kind] + bare.trimStart()
    })
    .join('\n')
  const text = block.slice(0, first) + changed + block.slice(last)
  const caret = Math.max(first, to + text.length - block.length)
  return { text, caret }
}

const TASK = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\][ \t])/gmu

/** The block with its thing to do number `index` done, or to do again. */
export function ticked(block: string, index: number): string {
  let seen = -1
  return block.replace(TASK, (whole, open: string, tick: string, close: string) => {
    seen += 1
    return seen === index ? `${open}${tick === ' ' ? 'x' : ' '}${close}` : whole
  })
}

/**
 * Where in the source of a block the person clicked, from the words drawn before that place: the
 * marks of Markdown, which are not drawn, are passed over.
 */
export function sourcePlace(source: string, drawnBefore: string): number {
  const wanted = [...drawnBefore].filter((letter) => letter.trim() !== '')
  if (wanted.length === 0) return 0
  let found = 0
  let at = 0
  for (const letter of source) {
    at += letter.length
    if (letter === wanted[found]) found += 1
    if (found === wanted.length) return at
  }
  return source.length
}
