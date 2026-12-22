// The room's search, on its wall (the wica-interface skill, "Wica is rooms you move through"): it
// finds words in the conversation the room shows, marks every match and the current one, and
// moves between them, scrolling the conversation, never the page, to the current match. The page
// itself stays as React drew it: the marks are the browser's highlights over the text, so a reply
// that streams in keeps its own elements, and the matches follow it. Ctrl+F, or ⌘F on a Mac,
// opens the search from anywhere in the room; pressed again in its field, it gives way to the
// browser's own search.

import { TextInput } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { countWords, findAll, findKey, startMatch, stepMatch } from './find.ts'

/** The names of the browser's highlights: every match, and the current one. */
const ALL = 'wica-find'
const NOW = 'wica-find-now'

/** What the search reads in the conversation: its text, outside buttons, tooltips and fields. */
const SKIP =
  '[aria-hidden="true"], .wic-tip, [role="button"], button, .wic-unseen, textarea, input, .wica-composer, script, style'

/** Whether the browser draws highlights over text (the CSS Custom Highlight API). */
const highlights = (): {
  set(name: string, value: unknown): void
  delete(name: string): void
} | null => {
  const api = (globalThis as { CSS?: { highlights?: unknown } }).CSS?.highlights
  const Highlight = (globalThis as { Highlight?: unknown }).Highlight
  return api && Highlight ? (api as never) : null
}

const highlight = (ranges: readonly Range[]) =>
  new (globalThis as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight(...ranges)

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

/** The closest box around `element` that scrolls up and down. */
function scrollerOf(element: Element | null): HTMLElement | null {
  for (let e = element?.parentElement ?? null; e; e = e.parentElement) {
    const overflow = getComputedStyle(e).overflowY
    if ((overflow === 'auto' || overflow === 'scroll') && e.scrollHeight > e.clientHeight) return e
  }
  return null
}

/**
 * Scrolls the conversation so that `range` stands in the middle of what the person sees; without
 * the browser's highlights, selects it, so that the current match still shows.
 */
function show(range: Range) {
  if (!highlights()) {
    const selection = getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }
  const scroller = scrollerOf(range.startContainer.parentElement)
  if (!scroller) return
  const box = range.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  scroller.scrollBy({
    top: box.top - (view.top + view.height / 2) + box.height / 2,
    behavior: reduced ? 'auto' : 'smooth',
  })
}

/**
 * The search bar of a room. `scope`: the conversation it searches; `onClose`: Escape or its close
 * button, which gives the focus back to the button that opened it.
 */
export function FindBar(props: {
  readonly scope: () => HTMLElement | null
  /** Tells the words looked for, so that the conversation opens what hides them. */
  readonly onSeek: (query: string) => void
  readonly onClose: () => void
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [ranges, setRanges] = useState<readonly Range[]>([])
  const [current, setCurrent] = useState(-1)
  const { scope, onClose } = props
  /** Whether the current match moved because the person searched, so the conversation scrolls to it. */
  const jump = useRef(false)

  // Every match, read again when the query changes and when the conversation does; a reply that
  // streams in changes the matches without moving the conversation.
  const read = useCallback(
    (fresh: boolean) => {
      jump.current = fresh
      const element = scope()
      const found = element && query.trim() !== '' ? rangesOf(element, query) : []
      setRanges(found)
      setCurrent((now) => {
        if (found.length === 0) return -1
        if (!fresh && now >= 0) return Math.min(now, found.length - 1)
        const top = scrollerOf(element)?.getBoundingClientRect().top ?? 0
        return startMatch(
          found.map((r) => r.getBoundingClientRect().top),
          top,
        )
      })
    },
    [scope, query],
  )
  useEffect(() => read(true), [read])
  useEffect(() => {
    const element = scope()
    if (!element) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new MutationObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(() => read(false), 150)
    })
    observer.observe(element, { subtree: true, childList: true, characterData: true })
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [scope, read])

  // The marks, drawn by the browser over the text; without highlights, the current match is
  // selected instead.
  useEffect(() => {
    const api = highlights()
    const now = ranges[current]
    if (api) {
      api.set(ALL, highlight(ranges))
      api.set(NOW, highlight(now ? [now] : []))
    }
    return () => {
      api?.delete(ALL)
      api?.delete(NOW)
    }
  }, [ranges, current])
  // A new search shows its first match; a reply that streams in moves nothing.
  useEffect(() => {
    const now = ranges[current]
    if (!now || !jump.current) return
    jump.current = false
    show(now)
  }, [ranges, current])

  const step = (back: boolean) => {
    const next = stepMatch(current, ranges.length, back)
    setCurrent(next)
    const range = ranges[next]
    if (range) show(range)
  }
  const words = countWords(current, ranges.length, query)
  return (
    <WebView role="search" aria-label="Find in this conversation" style={classes('wica-find')}>
      <TextInput
        id={id}
        label="Find in this conversation"
        className="wica-find-field"
        value={query}
        placeholder="Words to find"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(event) => {
          setQuery(event.target.value)
          props.onSeek(event.target.value)
        }}
        onKeyDown={(event) => {
          const key = findKey(event, true)
          // Ctrl+F in the field gives way to the browser's own search.
          if (key === null || key === 'open') return
          event.preventDefault()
          if (key === 'close') onClose()
          else step(key === 'previous')
        }}
      />
      <WebText aria-live="polite" style={classes('wica-find-count')}>
        {words}
      </WebText>
      <IconButton
        icon="caret-down"
        look="wica-find-up"
        tip="down"
        label="Previous match (Shift+Enter)"
        disabled={ranges.length === 0}
        onPress={() => step(true)}
      />
      <IconButton
        icon="caret-down"
        tip="down"
        label="Next match (Enter)"
        disabled={ranges.length === 0}
        onPress={() => step(false)}
      />
      <IconButton icon="x" tip="down" label="Close the search (Escape)" onPress={onClose} />
    </WebView>
  )
}

/** Opens the room's search with Ctrl+F or ⌘F, unless a dialog is open over the room. */
export function useFindShortcut(open: () => void, enabled: boolean) {
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    if (!enabled) return
    const key = (event: KeyboardEvent) => {
      if (findKey(event, false) !== 'open') return
      // In the search's own field, the browser's search takes over; a dialog keeps its focus.
      if ((event.target as Element | null)?.closest?.('.wica-find')) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      latest.current()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [enabled])
}
