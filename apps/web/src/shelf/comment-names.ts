// The names of the "Comment" buttons of a text, one beside each paragraph (ADR 0073).

import { type Block, blocksOf } from '@workers-intelligence-commons/wica-client/merge'
import { beginningOf } from '@workers-intelligence-commons/wica-client/passage'
import { say } from '../language/i18n.ts'

/** The first words of a paragraph: with "Comment on", six words at most, as a tooltip takes. */
function beginning(words: string, most: number): string {
  const line = beginningOf(words, 200)
  const cut = line.split(' ').slice(0, most).join(' ').slice(0, 40)
  return cut === line ? cut : `${cut.replace(/[\s….,;:]+$/u, '')}…`
}

/**
 * Tells the button of each paragraph of `text` from the others: by its first words, and by its
 * number too when another paragraph begins with the same ones.
 */
export function commentNames(text: string): (block: Block) => string {
  const blocks = blocksOf(text)
  const wordsOf = ({ start, end }: Block) => text.slice(start, end)
  const times = new Map<string, number>()
  for (const block of blocks) {
    const begins = beginning(wordsOf(block), 4)
    times.set(begins, (times.get(begins) ?? 0) + 1)
  }
  return (block) => {
    const begins = beginning(wordsOf(block), 4)
    const number = blocks.filter(({ start }) => start < block.start).length + 1
    if (begins === '') return say('shelf:commentNumber', { number })
    return (times.get(begins) ?? 0) > 1
      ? say('shelf:commentBoth', { number, words: beginning(wordsOf(block), 3) })
      : say('shelf:comment', { words: begins })
  }
}
