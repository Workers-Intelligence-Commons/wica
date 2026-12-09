// A reply cut into blocks while it streams, so that the blocks already written are parsed once and
// only the last one is parsed again with each new piece of text, as T3 Code does
// (github.com/pingdotgg/t3code, apps/web/src/components/chat/markdownStreamBlocks.ts).
//
// A cut falls at a blank line that closes every open block: each block then reads the same alone
// as inside the whole text. Syntax that ties blocks together, such as a footnote or a link
// definition used elsewhere, makes the whole text one block.

/** A line of syntax that can tie blocks together: display math in `\[`, raw HTML, a link definition. */
const SPANS_BLOCKS = [
  // Display math with `\[`, and raw HTML, which may run past a blank line.
  /^ {0,3}(?:\\\[|<[A-Za-z!?/])/u,
  // A footnote, whose definition may sit anywhere.
  /\[\^/u,
  // A link reference definition, which applies to the whole text, also inside a quote or a list.
  /^[ \t]*(?:(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))[ \t]*)*\[(?:\\[\s\S]|[^[\]\\])+\]:/u,
]

/**
 * An opening or closing fence of code, or of display math in `$$`, which runs to its closing fence
 * like code, and what follows it on its line.
 */
const FENCE = /^([ \t]*)(`{3,}|~{3,}|\${2,})(.*)$/u

/** The underline of a setext heading, which turns the paragraph above it into a heading. */
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/u

const BLANK = /^[ \t]*$/u

/** A line that, after a blank line, still belongs to the block before: indented, or a list item. */
const CONTINUES = /^(?:[ \t]|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$))/u

/**
 * Cuts Markdown into blocks that each parse alone as they would inside the whole text, or returns
 * null when the text uses syntax that ties blocks together.
 */
export function splitBlocks(text: string): string[] | null {
  if (text.includes('\r')) return null
  const blocks: string[] = []
  let blockStart = 0
  let lineStart = 0
  let fence: { readonly marker: string; readonly indent: number } | null = null
  let afterBlank = false
  let afterParagraphLine = false
  for (const line of text.split('\n')) {
    const fenceLine = FENCE.exec(line)
    if (fence !== null) {
      // Only a fence of the same character, at least as long, with nothing after it, closes.
      if (
        fenceLine !== null &&
        fenceLine[2]![0] === fence.marker[0] &&
        fenceLine[2]!.length >= fence.marker.length &&
        BLANK.test(fenceLine[3]!) &&
        fenceLine[1]!.length <= fence.indent + 3
      )
        fence = null
      afterParagraphLine = false
    } else if (BLANK.test(line)) {
      afterBlank = true
      afterParagraphLine = false
    } else {
      if (SPANS_BLOCKS.some((pattern) => pattern.test(line))) return null
      if (afterParagraphLine && SETEXT_UNDERLINE.test(line)) return null
      if (afterBlank && lineStart > blockStart && !CONTINUES.test(line)) {
        blocks.push(text.slice(blockStart, lineStart))
        blockStart = lineStart
      }
      afterBlank = false
      // A backtick or dollar fence's info string holds no backtick or dollar: "```a```" is inline
      // code, and "$$x$$" inline math.
      const marker = fenceLine?.[2]![0]
      const opens =
        fenceLine !== null &&
        !((marker === '`' || marker === '$') && fenceLine[3]!.includes(marker))
      if (opens) fence = { marker: fenceLine[2]!, indent: fenceLine[1]!.length }
      afterParagraphLine = !opens
    }
    lineStart += line.length + 1
  }
  blocks.push(text.slice(blockStart))
  return blocks
}
