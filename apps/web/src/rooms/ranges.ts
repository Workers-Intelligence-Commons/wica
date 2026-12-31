// Where words are on the page, for what marks them without changing what React drew.

import { findAll } from '@workers-intelligence-commons/wica-client/said'

/** What the search reads in the conversation: its text, outside buttons, tooltips and fields. */
const SKIP =
  '[aria-hidden="true"], .wic-tip, [role="button"], button, .wic-unseen, textarea, input, .wica-composer, script, style'

/** The element that lays out `node` as a block, so that two blocks' texts never run into one. */
function blockOf(node: Node, cache: Map<Element, Element>): Element | null {
  let element = node.parentElement
  const seen: Element[] = []
  while (element) {
    const known = cache.get(element)
    if (known) {
      for (const e of seen) cache.set(e, known)
      return known
    }
    seen.push(element)
    if (!getComputedStyle(element).display.startsWith('inline')) {
      for (const e of seen) cache.set(e, element)
      return element
    }
    element = element.parentElement
  }
  return null
}

/** Every match of `query` in the text `scope` shows, as ranges of the page, in reading order. */
export function rangesOf(scope: HTMLElement, query: string): Range[] {
  const nodes: { node: Text; at: number }[] = []
  let text = ''
  let block: Element | null = null
  const blocks = new Map<Element, Element>()
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const parent = node.parentElement
      if (!parent || parent.closest(SKIP) || parent.getClientRects().length === 0)
        return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const here = blockOf(node, blocks)
    // A line between two blocks, which no query holds, so that no match runs from one to the next.
    if (text !== '' && here !== block) text += '\n'
    block = here
    nodes.push({ node: node as Text, at: text.length })
    text += node.nodeValue ?? ''
  }
  const place = (offset: number, end: boolean) => {
    // The last node starting at or before the offset; at a node's end, the match ends in it.
    let found = nodes[0]!
    for (const n of nodes) {
      if (end ? n.at < offset : n.at <= offset) found = n
      else break
    }
    return { node: found.node, offset: offset - found.at }
  }
  return findAll(text, query).map((match) => {
    const range = document.createRange()
    const start = place(match.start, false)
    const end = place(match.end, true)
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    return range
  })
}
