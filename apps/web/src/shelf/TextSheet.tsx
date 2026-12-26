// A text of the shelf, changed in place (ADR 0073): it reads as a page, and the piece the person
// presses becomes its own words to write in, where it stands. What others write meanwhile comes in
// beside what the person types, is marked, and can be read word by word; every earlier version can
// be brought back.

import { Button, Skeleton, TextArea } from '@workers-intelligence-commons/components'
import {
  changesBetween,
  type Piece as Changed,
  type Block,
  blocksOf,
} from '@workers-intelligence-commons/wica-client/merge'
import type {
  TextVersionView,
  ThingContentView,
  ThingView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  passageIn,
  passageNow,
  type PassageRef,
  versionsSince,
} from '@workers-intelligence-commons/wica-client/passage'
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
import { commentOn } from '../composer/comments.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { describe } from '../failures.ts'
import { Markdown, TickContext } from '../markdown/Markdown.tsx'
import { Failure, Unread } from '../ui/kit.tsx'
import { enterAt, type LineKind, marked, sourcePlace, ticked, wrapped } from './blocks.ts'
import { useChange } from './actions.tsx'
import { commentNames } from './comment-names.ts'
import { differs, type Draft, type DraftState, type ServerText } from './draft.ts'
import { draftFor } from './drafts.ts'
import { useHeld } from './hold.ts'
import { around } from './piece.ts'
import { slid } from './slide.ts'
import { useShelfPlace, whenOf } from './place.ts'
import { bringIntoView, chosenIn, highlight, type Passage } from './view.ts'
import { useWriterName } from './who.ts'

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
  // A text just made opens ready to write in, once.
  const [starts] = useState(() => props.fresh && changes && draft.state().text === '')
  const [reading, setReading] = useState(false)
  const { text, open: writing } = state
  const hold = useHeld(view, state)

  // What comes from others leaves what the person looks at in its place.
  useEffect(() => {
    let moved = draft.state().moved
    const follow = () => {
      const now = draft.state()
      if (now.moved !== null && now.moved !== moved) hold(now.moved.from, now.moved.to)
      moved = now.moved
      setState(now)
    }
    draft.chooses(() => {
      const it = field.current
      return it === null ? null : [it.selectionStart, it.selectionEnd]
    })
    if (starts) draft.open(0, 0, 0)
    follow()
    return draft.subscribe(follow)
  }, [draft, hold, starts])
  useEffect(() => onWords(text), [onWords, text])
  // A text being composed, as dictation does, is not touched until its words are there.
  useEffect(() => {
    if (!composing.current) draft.heard(thing.version)
  }, [draft, thing.version])
  useEffect(() => {
    const leave = () => {
      draft.flush()
    }
    const hidden = () => void (document.visibilityState === 'hidden' && leave())
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      draft.shut()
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
    () =>
      new Set(
        [state.others, state.back].flatMap((it) =>
          it === null ? [] : [...changedBlocks(it.before, text)],
        ),
      ),
    [state.others, state.back, text],
  )
  const place = useShelfPlace()
  const { pointed, found } = usePointed(thing, draft, text)
  const [foundAt, foundTo] = [found?.start, found?.end]
  // The passage of a message comes into view once, and its words stay marked until the person goes on.
  const shown = useRef<PassageRef | null>(null)
  useLayoutEffect(() => {
    const passage =
      foundAt === undefined || foundTo === undefined ? null : { start: foundAt, end: foundTo }
    highlight(view.current, text, passage)
    if (passage === null || pointed === null || view.current === null || shown.current === pointed)
      return
    shown.current = pointed
    bringIntoView(view.current, text, passage)
  }, [foundAt, foundTo, pointed, text, writing, reading])
  useEffect(() => () => highlight(null, '', null), [])
  const { unpoint } = place ?? {}
  useEffect(() => {
    if (pointed === null) return
    draft.shut()
    setReading(false)
  }, [draft, pointed])
  useEffect(() => {
    if (writing !== null && shown.current !== null && shown.current === pointed) unpoint?.()
  }, [writing, pointed, unpoint])

  // What the person undoes may be far from what they look at: it comes into view.
  const undone = useRef(false)
  useLayoutEffect(() => {
    if (!undone.current || view.current === null || sheet.current === null) return
    undone.current = false
    if (state.back === null) return
    const { at, added } = differs(state.back.before, text)
    const words = text.slice(at, at + added)
    const blank = words.length - words.trimStart().length
    bringIntoView(view.current, text, { start: at + blank, end: at + words.trimEnd().length })
  }, [state, reading, text])

  const leave = () => {
    draft.shut()
    draft.flush()
  }
  /** What was chosen as the person began to press "Comment", which the press may let go. */
  const chosen = useRef<Passage | null>(null)
  const choosing = () => (sheet.current === null ? null : chosenIn(sheet.current, text))
  /** What is chosen in the field, which keeps it when the focus goes to a button. */
  const chosenInField = (open: Passage) => {
    const it = field.current
    return it === null || it.selectionStart === it.selectionEnd
      ? null
      : { start: open.start + it.selectionStart, end: open.start + it.selectionEnd }
  }
  /** Puts a passage in the message of the room: the words chosen in the paragraph, or all of it. */
  const comment = (block: Passage) => {
    const words = block === writing ? chosenInField(block) : (chosen.current ?? choosing())
    chosen.current = null
    const passage =
      words !== null && words.start < block.end && words.end > block.start ? words : block
    const { text: now, version } = draft.state()
    const ref = passageIn(now, passage, {
      thing: thing.id,
      name: thing.name,
      // What is not saved yet is in the version that this saves.
      version: draft.dirty() ? version + 1 : version,
    })
    if (ref === null || place === null) return
    getSelection()?.removeAllRanges()
    leave()
    if (!commentOn(place.room, ref)) return
    // On a phone the text gives half of the screen back to the conversation.
    requestAnimationFrame(() => {
      if (view.current !== null) bringIntoView(view.current, draft.state().text, passage)
    })
  }
  const nameOf = useMemo(() => commentNames(text), [text])
  const commentButton = (block: Passage) =>
    place === null || !place.changes || gone ? null : (
      <WebView style={classes('wica-piece-comment')}>
        <IconButton
          icon="chat-circle-dots"
          label={nameOf(block)}
          tip="left"
          onPress={() => comment(block)}
        />
      </WebView>
    )
  /** Goes on writing in another piece. */
  const write = (block: Block, caret: number) => draft.open(block.start, block.end, caret)
  const leaving = useRef(leave)
  leaving.current = leave
  /**
   * While the person presses another piece or a button around the text, the piece they leave stays
   * as it is: closing it would move what they press from under the press.
   */
  const pressing = useRef(false)
  const pressed = (event: PointerEvent) => {
    chosen.current = onComment(event) ? choosing() : null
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
  // Undo is Wica's own: the browser forgets what it can undo each time a text changes from elsewhere.
  useEffect(() => {
    const undo = (back: boolean) => {
      undone.current = true
      if (back ? draft.undo() : draft.redo()) setReading(false)
      else undone.current = false
    }
    const ours = (at: Element | null) =>
      at === null || at === document.body || at.closest('.wica-text') !== null
    const key = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || !ours(document.activeElement)) return
      const letter = event.key.toLowerCase()
      if (letter !== 'z' && letter !== 'y') return
      event.preventDefault()
      undo(letter === 'z' && !event.shiftKey)
    }
    // A phone and the browser's menu ask for it without a key.
    const asked = (event: InputEvent) => {
      if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return
      if (event.target !== field.current) return
      event.preventDefault()
      undo(event.inputType === 'historyUndo')
    }
    // Nothing changes in a text that is hidden behind its versions.
    if (!changes || props.history) return
    document.addEventListener('keydown', key)
    document.addEventListener('beforeinput', asked)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('beforeinput', asked)
    }
  }, [draft, changes, props.history])
  const press = useRef(pressed)
  press.current = pressed
  useEffect(() => {
    const element = sheet.current?.closest<HTMLElement>('.wica-open-thing')
    if (!element) return
    const down = (event: PointerEvent) => press.current(event)
    // The field keeps its cursor, and the text what is chosen in it, under a press of "Comment".
    const keep = (event: globalThis.MouseEvent) => void (onComment(event) && event.preventDefault())
    element.addEventListener('pointerdown', down)
    element.addEventListener('mousedown', keep)
    return () => {
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('mousedown', keep)
    }
  }, [reading, props.history])
  /** Writes at the end of the text, in a paragraph of its own. */
  const goOn = () => {
    draft.shut()
    const end = draft.state().text.trimEnd().length
    draft.open(end, end, 0)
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
      draft.write(typed.text, [typed.caret, typed.caret])
    } else if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'i')) {
      event.preventDefault()
      const next = wrapped(it.value, from, to, event.key === 'b' ? '**' : '*')
      draft.write(next.text, [next.from, next.to])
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
      if (draft.join()) event.preventDefault()
    }
  }
  const mark = (kind: LineKind | 'bold') => {
    const it = field.current
    if (it === null) return
    const [from, to] = [it.selectionStart, it.selectionEnd]
    if (kind === 'bold') {
      const next = wrapped(it.value, from, to, '**')
      return draft.write(next.text, [next.from, next.to])
    }
    const next = marked(it.value, from, to, kind)
    draft.write(next.text, [next.caret, next.caret])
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

  const { before, after } = around(text, writing)
  // The piece being written counts as one, so that the others stay the same ones around it.
  const piece = (first: number) => (block: Block, i: number) => (
    <WebView key={first + i} style={classes('wica-piece-row')}>
      <Piece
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
      {commentButton(block)}
    </WebView>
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
                // The same field whatever comes above it: a new one would lose the keys typed meanwhile.
                key="writing"
                style={classes(
                  `wica-writing${
                    [...touched].some((at) => at >= writing.start && at <= writing.end)
                      ? ' wica-piece-changed'
                      : ''
                  }`,
                )}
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
                  data-start={writing.start}
                  value={text.slice(writing.start, writing.end)}
                  onChange={(event) => draft.write(event.target.value, null)}
                  onKeyDown={onKey}
                  onCompositionStart={() => void (composing.current = true)}
                  onCompositionEnd={() => {
                    composing.current = false
                    draft.heard(thing.version)
                  }}
                />
                {text.slice(writing.start, writing.end).trim() === ''
                  ? null
                  : commentButton(writing)}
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
        {pointed === null || found === undefined || found?.changed === false ? null : (
          <WebView style={classes('wica-text-others')} role="status">
            <WebText role="paragraph" style={classes('wica-text-others-words')}>
              {found === null
                ? 'These words are not in the text any more. They were:'
                : 'These words changed since the comment. They were:'}
            </WebText>
            <WebView style={classes('wica-passage-whole')}>
              <Markdown text={pointed.words} />
            </WebView>
            <Button variant="quiet" label="Got it" onClick={() => unpoint?.()} />
          </WebView>
        )}
        {state.stuck === null ? null : (
          <WebView style={classes('wica-text-others')} role="status">
            <WebText role="paragraph" style={classes('wica-text-others-words')}>
              {state.stuck === 'undo'
                ? 'Your last change can no longer be undone: someone changed the same words since.'
                : 'This change can no longer be done again: someone changed the same words since.'}
            </WebText>
          </WebView>
        )}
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

/**
 * The passage of a message the person pressed, when it is of this text, and where it is in the text
 * now: `null` once it is gone, `undefined` until Wica said how the text was then.
 */
function usePointed(thing: ThingView, draft: Draft, text: string) {
  const client = useWicaClient()
  const place = useShelfPlace()
  const mine = place?.pointed?.passage.thing === thing.id ? place.pointed : null
  const [was, setWas] = useState<{ readonly of: object; readonly texts: readonly string[] } | null>(
    null,
  )
  useEffect(() => {
    if (mine === null) return
    let left = false
    void versionsFrom(client, thing.id, mine.passage.version).then((read) => {
      if (!left) setWas({ of: mine, texts: read })
    })
    return () => void (left = true)
  }, [client, draft, thing.id, mine])
  const passage = mine?.passage ?? null
  const ready = was !== null && was.of === mine
  const found = useMemo(
    () =>
      passage !== null && ready ? passageNow(was.texts, text, passage, passage.words) : undefined,
    [passage, ready, was, text],
  )
  return { pointed: passage, found }
}

/** What a text said in each version since the one a passage was commented in, the first one first. */
async function versionsFrom(client: ReturnType<typeof useWicaClient>, id: string, version: number) {
  const all = await client.textVersions(id)
  if (!all.ok) return []
  const read = await Promise.all(
    versionsSince(
      all.value.versions.map((it) => it.version),
      version,
    ).map((it) => client.textVersion(id, it)),
  )
  return read.flatMap((it) => (it.ok && it.value.text !== undefined ? [it.value.text] : []))
}

const onComment = (event: Event) =>
  (event.target as Element | null)?.closest?.('.wica-piece-comment') != null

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
    const from = useRef<readonly [number, number] | null>(null)
    useEffect(() => {
      const element = box.current
      if (element === null) return
      const down = (event: PointerEvent) => void (from.current = [event.clientX, event.clientY])
      // Words already chosen are not dragged away by the press that opens the piece.
      const still = (event: Event) => event.preventDefault()
      element.addEventListener('pointerdown', down)
      element.addEventListener('dragstart', still)
      return () => {
        element.removeEventListener('pointerdown', down)
        element.removeEventListener('dragstart', still)
      }
    }, [props.changes])
    const press = (event: MouseEvent<HTMLElement>) => {
      // A link opens, and words the person chooses stay chosen.
      if ((event.target as HTMLElement).closest('a, button')) return
      const chosen = getSelection()
      if (chosen?.isCollapsed === false) {
        if (slid(from.current, event) || event.shiftKey) return
        chosen.removeAllRanges()
      }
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
