// A text of the shelf, changed in place (ADR 0073): it reads as a page, and the piece the person
// presses becomes its own words to write in, where it stands. What others write meanwhile comes in
// beside what the person types, is marked, and can be read word by word; every earlier version can
// be brought back.

import { Button, Skeleton, TextArea } from '@workers-intelligence-commons/components'
import {
  changesBetween,
  type Piece as Changed,
  placeAfter,
} from '@workers-intelligence-commons/wica-client/merge'
import type {
  TextVersionView,
  ThingContentView,
  ThingView,
} from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  type KeyboardEvent,
  memo,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { describe } from '../failures.ts'
import { Markdown, TickContext } from '../markdown/Markdown.tsx'
import { Failure, Unread } from '../ui/kit.tsx'
import {
  type Block,
  blocksOf,
  enterAt,
  type LineKind,
  marked,
  sourcePlace,
  ticked,
  wrapped,
} from './blocks.ts'
import { useChange } from './actions.tsx'
import type { Draft, DraftState, ServerText } from './draft.ts'
import { draftFor } from './drafts.ts'
import { useHeld } from './hold.ts'
import { whenOf } from './place.ts'
import { useWriterName } from './who.ts'

/** The piece the person writes in, as places of the text, and where to put the cursor in it. */
type Writing = {
  readonly start: number
  readonly end: number
  /** From and to, inside the piece; `null` leaves the cursor where the browser has it. */
  readonly caret: readonly [number, number] | null
}

const SAVING: Readonly<Record<DraftState['saving'], string>> = {
  saved: 'Saved',
  typing: 'Saving…',
  saving: 'Saving…',
  waiting: 'Not saved yet. It stays on this device and goes as soon as Wica answers.',
}

export function TextSheet(props: {
  readonly thing: ThingView
  readonly start: ThingContentView
  readonly changes: boolean
  /** Erased by someone else: what is written in it goes nowhere. */
  readonly gone: boolean
  /** A text just made, which opens ready to write in. */
  readonly fresh: boolean
  readonly history: boolean
  readonly onHistory: (open: boolean) => void
  /** What is said of the text itself, such as that it is off the shelf. */
  readonly notice: ReactNode
  /** The text as it is now. */
  readonly onWords: (text: string) => void
}) {
  const { thing, start, changes, gone, onWords } = props
  const client = useWicaClient()
  const [draft] = useState<Draft>(() => draftFor(client, thing.id, start as ServerText))
  const field = useRef<HTMLTextAreaElement | null>(null)
  const sheet = useRef<HTMLDivElement | null>(null)
  const composing = useRef(false)
  const view = useRef<HTMLDivElement | null>(null)
  const [state, setState] = useState(draft.state)
  const [writing, setWriting] = useState<Writing | null>(() =>
    props.fresh && changes && draft.state().text === ''
      ? { start: 0, end: 0, caret: [0, 0] }
      : null,
  )
  const [reading, setReading] = useState(false)
  const { text } = state
  const hold = useHeld(view, state)

  // What comes from others moves the piece being written and its cursor along with the words.
  useEffect(() => {
    let moved = draft.state().moved
    const follow = () => {
      const now = draft.state()
      if (now.moved !== null && now.moved !== moved) {
        const { from, to } = now.moved
        hold(from, to)
        const at = field.current
        setWriting((it) => {
          if (it === null) return null
          const begins = placeAfter(from, to, it.start, 'after')
          const ends = Math.max(begins, placeAfter(from, to, it.end))
          const place = (offset: number) =>
            Math.min(ends, Math.max(begins, placeAfter(from, to, it.start + offset))) - begins
          return {
            start: begins,
            end: ends,
            caret: at === null ? null : [place(at.selectionStart), place(at.selectionEnd)],
          }
        })
      }
      moved = now.moved
      setState(now)
    }
    follow()
    return draft.subscribe(follow)
  }, [draft, hold])
  useEffect(() => onWords(text), [onWords, text])
  // A text being composed, as dictation does, is not touched until its words are there.
  useEffect(() => {
    if (!composing.current) draft.heard(thing.version)
  }, [draft, thing.version])
  useEffect(() => {
    const leave = () => draft.flush()
    const hidden = () => void (document.visibilityState === 'hidden' && leave())
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      leave()
    }
  }, [draft])

  // Of an erased text, nothing is left to save once the person leaves it.
  const over = useRef(gone)
  over.current = gone
  useEffect(
    () => () => {
      if (over.current) draft.drop()
    },
    [draft],
  )

  // The field is as tall as its words, and its cursor goes where the change put it.
  useLayoutEffect(() => {
    const it = field.current
    if (it === null || writing === null) return
    it.style.height = 'auto'
    it.style.height = `${it.scrollHeight}px`
    if (writing.caret === null) return
    if (document.activeElement !== it) it.focus({ preventScroll: true })
    it.setSelectionRange(...writing.caret)
  }, [writing, text])

  const blocks = useMemo(() => blocksOf(text), [text])
  const touched = useMemo(
    () => (state.others === null ? new Set<number>() : changedBlocks(state.others.before, text)),
    [state.others, text],
  )

  const put = (piece: string, caret: Writing['caret']) => {
    if (writing === null) return
    const { start: from, end: to } = writing
    setWriting({ start: from, end: from + piece.length, caret })
    draft.type(text.slice(0, from) + piece + text.slice(to))
  }
  /**
   * Changes the piece as the keyboard would, so that the browser can undo it: a value set from here
   * would end what can be undone.
   */
  const rewrite = (it: HTMLTextAreaElement, next: string, caret: readonly [number, number]) => {
    const was = it.value
    let from = 0
    while (from < was.length && from < next.length && was[from] === next[from]) from++
    let same = 0
    while (
      same < Math.min(was.length, next.length) - from &&
      was[was.length - 1 - same] === next[next.length - 1 - same]
    )
      same++
    const added = next.slice(from, next.length - same)
    it.setSelectionRange(from, was.length - same)
    const done =
      added === ''
        ? document.execCommand('delete')
        : document.execCommand('insertText', false, added)
    if (!done || it.value !== next) return put(next, caret)
    setWriting((now) => (now === null ? null : { ...now, caret }))
  }
  /** Closes the hole a piece left empty makes; gives how far what follows it moved. */
  const closeHole = (): number => {
    if (writing === null || text.slice(writing.start, writing.end).trim() !== '') return 0
    const kept = text.slice(0, writing.start).trimEnd()
    const next = text.slice(writing.end).trimStart()
    const closed = kept === '' || next === '' ? kept + next : `${kept}\n\n${next}`
    draft.type(closed)
    return closed.length - text.length
  }
  const leave = () => {
    if (writing === null) return
    closeHole()
    setWriting(null)
    draft.flush()
  }
  /** Goes on writing in another piece. */
  const write = (block: Block, caret: number) => {
    const by = writing !== null && block.start >= writing.end ? closeHole() : (closeHole(), 0)
    setWriting({ start: block.start + by, end: block.end + by, caret: [caret, caret] })
  }
  const leaving = useRef(leave)
  leaving.current = leave
  /**
   * While the person presses another piece or a button around the text, the piece they leave stays
   * as it is: closing it would move what they press from under the press.
   */
  const pressing = useRef(false)
  const pressed = (event: PointerEvent) => {
    if (field.current === null || inWriting(event.target as Element)) return
    pressing.current = true
    const released = () => {
      removeEventListener('pointerup', released)
      removeEventListener('pointercancel', released)
      setTimeout(() => {
        pressing.current = false
        if (!inWriting(document.activeElement)) leaving.current()
      }, 0)
    }
    addEventListener('pointerup', released)
    addEventListener('pointercancel', released)
  }
  const press = useRef(pressed)
  press.current = pressed
  useEffect(() => {
    const element = sheet.current?.closest<HTMLElement>('.wica-open-thing')
    if (!element) return
    const down = (event: PointerEvent) => press.current(event)
    element.addEventListener('pointerdown', down)
    return () => element.removeEventListener('pointerdown', down)
  }, [reading, props.history])
  /** Writes at the end of the text, in a piece of its own. */
  const goOn = () => {
    const kept = text.trimEnd()
    const gap = kept === '' ? '' : '\n\n'
    draft.type(kept + gap)
    const end = kept.length + gap.length
    setWriting({ start: end, end, caret: [0, 0] })
  }
  const step = (by: -1 | 1) => {
    if (writing === null) return
    const next =
      by === 1
        ? blocks.find((block) => block.start >= writing.end && block.start > writing.start)
        : blocks.findLast((block) => block.end <= writing.start)
    if (next !== undefined) write(next, by === 1 ? 0 : next.end - next.start)
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (writing === null || event.nativeEvent.isComposing) return
    const it = event.currentTarget
    const [from, to] = [it.selectionStart, it.selectionEnd]
    const alone = from === to
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      const at = writing.start
      leave()
      requestAnimationFrame(() =>
        sheet.current?.querySelector<HTMLElement>(`[data-at="${at}"]`)?.focus(),
      )
    } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      const typed = enterAt(it.value, from, to)
      rewrite(it, typed.text, [typed.caret, typed.caret])
    } else if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'i')) {
      event.preventDefault()
      const next = wrapped(it.value, from, to, event.key === 'b' ? '**' : '*')
      rewrite(it, next.text, [next.from, next.to])
    } else if (alone && from === 0 && (event.key === 'ArrowUp' || event.key === 'ArrowLeft')) {
      if (blocks.some((block) => block.end <= writing.start)) event.preventDefault()
      step(-1)
    } else if (
      alone &&
      from === it.value.length &&
      (event.key === 'ArrowDown' || event.key === 'ArrowRight')
    ) {
      if (blocks.some((block) => block.start >= writing.end)) event.preventDefault()
      step(1)
    } else if (event.key === 'Backspace' && alone && from === 0) {
      const before = blocks.findLast((block) => block.end <= writing.start)
      if (before === undefined) return
      event.preventDefault()
      const joined = text.slice(before.start, before.end) + it.value
      const caret = before.end - before.start
      draft.type(text.slice(0, before.start) + joined + text.slice(writing.end))
      setWriting({
        start: before.start,
        end: before.start + joined.length,
        caret: [caret, caret],
      })
    }
  }
  const mark = (kind: LineKind | 'bold') => {
    const it = field.current
    if (it === null) return
    const [from, to] = [it.selectionStart, it.selectionEnd]
    if (kind === 'bold') {
      const next = wrapped(it.value, from, to, '**')
      return rewrite(it, next.text, [next.from, next.to])
    }
    const next = marked(it.value, from, to, kind)
    rewrite(it, next.text, [next.caret, next.caret])
  }

  if (props.history)
    return (
      <Versions
        thing={thing}
        changes={changes}
        onClose={() => props.onHistory(false)}
        onBrought={(now) => {
          draft.brought(now)
          props.onHistory(false)
        }}
      />
    )

  const shown = blocks.filter(
    (block) => writing === null || block.end <= writing.start || block.start >= writing.end,
  )
  const before = writing === null ? shown : shown.filter((block) => block.end <= writing.start)
  const after = writing === null ? [] : shown.filter((block) => block.start >= writing.end)
  // The piece being written counts as one, so that the others stay the same ones around it.
  const piece = (first: number) => (block: Block, i: number) => (
    <Piece
      key={first + i}
      source={text.slice(block.start, block.end)}
      at={block.start}
      changes={changes}
      touched={touched.has(block.start)}
      onWrite={(caret) => write(block, caret)}
      onTick={(index) => {
        // The text may have changed elsewhere since this piece was drawn.
        const now = draft.state().text
        const source = now.slice(block.start, block.end)
        draft.type(now.slice(0, block.start) + ticked(source, index) + now.slice(block.end))
        draft.flush()
      }}
    />
  )
  return (
    <WebView style={classes('wica-text')}>
      <WebView ref={view} style={classes('wica-text-scroll')}>
        {reading && state.others !== null ? (
          <Changes pieces={changesBetween(state.others.before, text)} />
        ) : (
          <WebView ref={sheet} style={classes('wica-text-sheet')}>
            {before.map(piece(0))}
            {writing === null ? null : (
              <WebView
                key={before.length}
                style={classes('wica-writing')}
                onBlur={(blurred) => {
                  const event = blurred as unknown as FocusEvent
                  // The window losing the focus is no reason to leave the piece.
                  if (
                    pressing.current ||
                    inWriting(event.relatedTarget as Element | null) ||
                    !document.hasFocus()
                  )
                    return
                  leave()
                }}
              >
                <TextArea
                  ref={field}
                  label="The words of this piece"
                  className="wica-bare-field wica-writing-field"
                  rows={1}
                  value={text.slice(writing.start, writing.end)}
                  onChange={(event) => put(event.target.value, null)}
                  onKeyDown={onKey}
                  onCompositionStart={() => void (composing.current = true)}
                  onCompositionEnd={() => {
                    composing.current = false
                    draft.heard(thing.version)
                  }}
                />
                <WebView
                  style={classes('wica-writing-tools')}
                  role="toolbar"
                  aria-label="How it looks"
                >
                  {(
                    [
                      ['title', 'Title'],
                      ['bold', 'Bold'],
                      ['list', 'List'],
                      ['tasks', 'To do'],
                    ] as const
                  ).map(([kind, label]) => (
                    <WebPressable
                      role="button"
                      key={kind}
                      style={classes('wica-writing-tool wic-focus')}
                      // The piece keeps the cursor and what is chosen in it.
                      onMouseDown={(event) => event.preventDefault()}
                      onPress={() => mark(kind)}
                    >
                      <WebText style={classes('wica-writing-word')}>{label}</WebText>
                    </WebPressable>
                  ))}
                </WebView>
              </WebView>
            )}
            {after.map(piece(before.length + 1))}
            {changes ? (
              <WebPressable
                role="button"
                style={classes('wica-text-more wic-focus')}
                onPress={goOn}
              >
                <WebText style={classes('wica-writing-word')}>
                  {text.trim() === '' && writing === null ? 'Write here' : 'Write more'}
                </WebText>
              </WebPressable>
            ) : null}
          </WebView>
        )}
      </WebView>
      {/* What is said of the text stands under it, where it never moves the words. */}
      <WebView style={classes('wica-text-foot')}>
        {props.notice}
        <Others
          state={state}
          reading={reading}
          onRead={() => setReading(!reading)}
          onSeen={() => {
            setReading(false)
            draft.seen()
          }}
        />
        {state.refused === null || gone ? null : (
          <WebView style={classes('wica-text-refused')}>
            <Failure>
              {`${describe(state.refused)} What you wrote is still here, on this device.`}
            </Failure>
            <Button variant="quiet" label="Try again" onClick={() => draft.retry()} />
            <Button
              variant="quiet"
              label="Copy what I wrote"
              onClick={() => void navigator.clipboard.writeText(text)}
            />
          </WebView>
        )}
        {changes || (writing !== null && !gone) ? (
          <WebText style={classes('wica-text-state')} role="status">
            {SAVING[state.saving]}
          </WebText>
        ) : null}
      </WebView>
    </WebView>
  )
}

/** Whether an element is the piece being written, or a tool of it. */
const inWriting = (element: Element | null) => element?.closest?.('.wica-writing') != null

/** The blocks of `text` that hold something `before` did not, or that lost something. */
function changedBlocks(before: string, text: string): Set<number> {
  const blocks = blocksOf(text)
  const changed = new Set<number>()
  let at = 0
  for (const piece of changesBetween(before, text)) {
    const length = piece.kind === 'removed' ? 0 : piece.text.length
    if (piece.kind !== 'same' && piece.text.trim() !== '')
      for (const block of blocks)
        if (block.start <= at + length && block.end >= at) changed.add(block.start)
    at += length
  }
  return changed
}

/** One piece of the text as it reads, which a press opens to write in. */
const Piece = memo(
  function Piece(props: {
    readonly source: string
    readonly at: number
    readonly changes: boolean
    readonly touched: boolean
    readonly onWrite: (caret: number) => void
    readonly onTick: (index: number) => void
  }) {
    const box = useRef<HTMLDivElement | null>(null)
    const { onTick } = props
    const tick = useCallback(
      (pressed: HTMLElement) =>
        onTick([...(box.current?.querySelectorAll('.wica-tick') ?? [])].indexOf(pressed)),
      [onTick],
    )
    const press = (event: MouseEvent<HTMLElement>) => {
      // A link opens, and words the person chooses stay chosen.
      if ((event.target as HTMLElement).closest('a, button')) return
      if (getSelection()?.isCollapsed === false) return
      props.onWrite(placePressed(event, props.source))
    }
    const drawn = (
      <TickContext value={props.changes ? tick : null}>
        <Markdown text={props.source} />
      </TickContext>
    )
    const look = `wica-piece${props.touched ? ' wica-piece-changed' : ''}`
    if (!props.changes) return <WebView style={classes(look)}>{drawn}</WebView>
    return (
      <WebView
        ref={box}
        role="group"
        aria-label={`${props.touched ? 'Changed. ' : ''}Press Enter to write here`}
        tabIndex={0}
        dataSet={{ at: String(props.at) }}
        style={classes(`${look} wica-piece-open wic-focus`)}
        onClick={(pressed) => press(pressed as unknown as MouseEvent<HTMLElement>)}
        onKeyDown={(pressed) => {
          const event = pressed as unknown as KeyboardEvent
          if (event.key !== 'Enter' || event.target !== event.currentTarget) return
          event.preventDefault()
          props.onWrite(props.source.length)
        }}
      >
        {drawn}
      </WebView>
    )
  },
  // The functions act on the text as it is when they are called for a piece drawn again only when
  // what it shows, or where it stands, changed.
  (a, b) =>
    a.source === b.source && a.at === b.at && a.changes === b.changes && a.touched === b.touched,
)

/** Where in the source the person pressed. */
function placePressed(event: MouseEvent<HTMLElement>, source: string): number {
  const page = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const position = page.caretPositionFromPoint?.(event.clientX, event.clientY)
  const range = position ? null : page.caretRangeFromPoint?.(event.clientX, event.clientY)
  const node = position?.offsetNode ?? range?.startContainer
  const offset = position?.offset ?? range?.startOffset
  if (node === undefined || offset === undefined || !event.currentTarget.contains(node))
    return source.length
  const before = document.createRange()
  before.selectNodeContents(event.currentTarget)
  before.setEnd(node, offset)
  return sourcePlace(source, before.toString())
}

/** Says who changed the text while the person had it, and shows what they changed. */
function Others(props: {
  readonly state: DraftState
  readonly reading: boolean
  readonly onRead: () => void
  readonly onSeen: () => void
}) {
  const nameOf = useWriterName()
  const { others, twice } = props.state
  if (others === null && !twice) return null
  const name = others === null ? null : nameOf(others.by)
  return (
    <WebView style={classes('wica-text-others')} role="status">
      <WebText role="paragraph" style={classes('wica-text-others-words')}>
        {name === null ? '' : `${name} changed this text. `}
        {twice
          ? 'You both changed the same words, so both versions are in the text: keep the one you want.'
          : ''}
      </WebText>
      {others === null ? null : (
        <Button
          variant="quiet"
          label={props.reading ? 'Back to the text' : 'See what changed'}
          onClick={props.onRead}
        />
      )}
      <Button variant="quiet" label="Got it" onClick={props.onSeen} />
    </WebView>
  )
}

/** A text with what was added and removed in it. */
function Changes(props: { readonly pieces: readonly Changed[] }) {
  return (
    <WebText style={classes('wica-changes')}>
      {props.pieces.map((piece, i) =>
        piece.kind === 'added' ? (
          <WebText role="insertion" key={i}>
            {piece.text}
          </WebText>
        ) : piece.kind === 'removed' ? (
          <WebText role="deletion" key={i}>
            {piece.text}
          </WebText>
        ) : (
          <WebText key={i}>{piece.text}</WebText>
        ),
      )}
    </WebText>
  )
}

/** The earlier versions of a text, each with what it changed, to bring one back. */
function Versions(props: {
  readonly thing: ThingView
  readonly changes: boolean
  readonly onClose: () => void
  readonly onBrought: (now: ServerText) => void
}) {
  const { thing } = props
  const client = useWicaClient()
  const change = useChange()
  const nameOf = useWriterName()
  // The list stays as it was opened, so that no row moves while the person aims at one.
  const [opened] = useState(thing.version)
  const listed = useResource((c) => c.textVersions(thing.id), `${thing.id}/${opened}`)
  const [open, setOpen] = useState<number | null>(null)
  const top = (
    <WebView style={classes('wica-text-top')}>
      <Button variant="quiet" label="Back to the text" onClick={props.onClose} />
    </WebView>
  )
  if (listed.state === 'failed')
    return (
      <WebView style={classes('wica-text-scroll')}>
        {top}
        <Unread onRetry={listed.reload}>{describe(listed.failure)}</Unread>
      </WebView>
    )
  if (listed.state === 'loading')
    return (
      <WebView style={classes('wica-text-scroll')}>
        {top}
        <Skeleton lines={3} label="Loading its versions" />
      </WebView>
    )
  const { versions } = listed.value
  return (
    <WebView style={classes('wica-text-scroll')}>
      {top}
      <WebView role="list" style={classes('wica-text-versions')}>
        {versions.map((version: TextVersionView, i) => (
          <WebView role="listitem" key={version.version}>
            <WebPressable
              role="button"
              style={classes('wica-text-version wic-focus')}
              aria-expanded={open === version.version}
              onPress={() => setOpen(open === version.version ? null : version.version)}
            >
              <WebText style={classes('wica-text-version-who')}>{nameOf(version.by)}</WebText>
              <WebText style={classes('wica-text-version-when')}>
                {i === 0 ? `now, since ${whenOf(version.at)}` : whenOf(version.at)}
              </WebText>
            </WebPressable>
            {open === version.version ? (
              <Version
                thing={thing.id}
                version={version.version}
                before={versions[i + 1]?.version ?? null}
              >
                {props.changes && i > 0 ? (
                  <Button
                    variant="ink"
                    label="Bring this version back"
                    onClick={() =>
                      void change(client.bringBackText(thing.id, version.version)).then((now) => {
                        if (now !== null) props.onBrought(now)
                      })
                    }
                  />
                ) : null}
              </Version>
            ) : null}
          </WebView>
        ))}
      </WebView>
    </WebView>
  )
}

function Version(props: {
  readonly thing: string
  readonly version: number
  readonly before: number | null
  readonly children: ReactNode
}) {
  const { thing, version, before } = props
  const read = useResource((client) => client.textVersion(thing, version), `${thing}/${version}`)
  const earlier = useResource(
    (client) => client.textVersion(thing, before ?? version),
    `${thing}/${before ?? version}`,
  )
  if (read.state === 'failed')
    return <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
  if (read.state === 'loading' || earlier.state === 'loading')
    return <Skeleton lines={3} label="Loading this version" />
  const text = read.value.text ?? ''
  const was = earlier.state === 'ready' ? (earlier.value.text ?? '') : text
  return (
    <WebView style={classes('wica-text-version-text')}>
      {props.children}
      <Changes pieces={changesBetween(was, text)} />
    </WebView>
  )
}
