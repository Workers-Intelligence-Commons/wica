// Markdown read into a tree (mdast) with GitHub's additions (tables, strikethrough, task lists,
// links written bare) and math, and the cache that parses a streaming reply one block at a time.

import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { mathFromMarkdown } from 'mdast-util-math'
import { gfm } from 'micromark-extension-gfm'
import { math } from 'micromark-extension-math'
import remend from 'remend'
import { splitBlocks } from './blocks.ts'

// The tree's types, named from the parser: `mdast` is a package of types only, which the
// dependency rules cannot resolve.
export type Root = ReturnType<typeof fromMarkdown>
export type RootContent = Root['children'][number]
type Node<T extends string> = Extract<RootContent, { type: T }>
export type PhrasingContent = Node<'paragraph'>['children'][number]
export type Definition = Node<'definition'>
export type List = Node<'list'>
export type ListItem = List['children'][number]
export type Table = Node<'table'>
type Code = Node<'code'>

/** A code block whose closing fence has not arrived yet. */
export type OpenCode = Code & { data?: { open?: boolean } }

/** A closing fence at the end of a code block's source. */
const CLOSING_FENCE = /\n[ \t]*(`{3,}|~{3,})[ \t]*$/u

/** Reads Markdown into a tree, marking each fenced code block that is still open. */
export function parseMarkdown(text: string): Root {
  const root = fromMarkdown(text, {
    // Inline math takes `$$`, not a single `$`: two prices in one sentence stay text.
    extensions: [gfm(), math({ singleDollarTextMath: false })],
    mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
  })
  markOpenFences(root.children, text)
  return root
}

function markOpenFences(nodes: readonly RootContent[], text: string): void {
  for (const node of nodes) {
    if (node.type === 'code') {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start === undefined || end === undefined) continue
      const source = text.slice(start, end).trimStart()
      const opener = /^(`{3,}|~{3,})/u.exec(source)?.[1]
      if (opener === undefined) continue
      const closer = CLOSING_FENCE.exec(source)?.[1]
      const closed =
        closer !== undefined && closer[0] === opener[0] && closer.length >= opener.length
      if (!closed) (node as OpenCode).data = { ...node.data, open: true }
    } else if ('children' in node) {
      markOpenFences(node.children as RootContent[], text)
    }
  }
}

/** A block of a reply and its tree, the same object as long as its text does not change. */
export type Block = { readonly source: string; readonly root: Root }

/**
 * Parses a reply as it streams: the blocks already written come from the cache by their text, and
 * only the last one is parsed again. While the reply streams, the last block is completed first,
 * so a bold or a code span still open does not show its markers.
 */
export class BlockCache {
  private parsed = new Map<string, Root>()
  private last: { readonly source: string; readonly root: Root } | null = null
  private readonly parse: (text: string) => Root
  /** `parse` reads one block; tests count its calls. */
  constructor(parse: (text: string) => Root = parseMarkdown) {
    this.parse = parse
  }

  blocks(text: string, streaming: boolean): Block[] {
    const sources = splitBlocks(text) ?? [text]
    const kept = new Map<string, Root>()
    const blocks = sources.map((source, i): Block => {
      if (streaming && i === sources.length - 1) {
        const completed = remend(source)
        if (this.last?.source !== completed)
          this.last = { source: completed, root: this.parse(completed) }
        return { source, root: this.last.root }
      }
      const root = kept.get(source) ?? this.parsed.get(source) ?? this.parse(source)
      kept.set(source, root)
      return { source, root }
    })
    this.parsed = kept
    return blocks
  }
}
