// The blocks of a Markdown text: a run of lines with no empty line between them, or a fenced piece
// of code whole. The merge and the page that writes both count in blocks (ADR 0073), so that what
// two people wrote apart stays apart. Every place is a place of the text itself.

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
