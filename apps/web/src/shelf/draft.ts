// The text of the shelf the person is changing (ADR 0073). It keeps what they typed until Wica took
// it, on this device too, and brings in what others wrote meanwhile, so that no word is lost
// whatever comes first: a save, an answer, a change by a Wicamarade, or the network going away.
//
// A save says which text it started from. One that got no answer may have been taken all the same,
// so it is sent again as it was, under the same name, before anything typed after it. Pure of React
// and of the page, so that a test can drive it.

import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import type { SavedTextView, ThingWriter } from '@workers-intelligence-commons/wica-client/api'
import {
  holdsBoth,
  mergeTexts,
  newSentences,
  sentencesOf,
} from '@workers-intelligence-commons/wica-client/merge'
import { brought, closed, followed, joined, type Open, written } from './piece.ts'

type Answer<A> = Promise<
  { readonly ok: true; readonly value: A } | { readonly ok: false; readonly failure: ClientFailure }
>

export type ServerText = Pick<SavedTextView, 'text' | 'version' | 'by'>

/** A save on its way. */
type Save = { readonly was: string; readonly text: string; readonly action: string }

/** What this device keeps of a text not taken yet. */
export type KeptDraft = { readonly base: string; readonly text: string; readonly save: Save | null }

export type DraftPorts = {
  readonly read: () => Answer<ServerText>
  readonly save: (save: Save) => Answer<ServerText & { readonly twice: boolean }>
  /** Keeps the draft on this device, or forgets it with `null`. */
  readonly keep: (draft: KeptDraft | null) => void
  readonly newId: () => string
  /** Runs `task` after `ms`; the function it gives calls it off. */
  readonly later: (task: () => void, ms: number) => () => void
}

/** What the person sees of it. */
export type DraftState = {
  readonly text: string
  /** The piece the person writes in. */
  readonly open: Open | null
  readonly version: number
  readonly saving: 'saved' | 'typing' | 'saving' | 'waiting'
  /** Why Wica will not take it; what was typed stays here. */
  readonly refused: ClientFailure | null
  /** What others changed since the person last looked: the text without it, and who wrote last. */
  readonly others: { readonly before: string; readonly by: ThingWriter } | null
  /** Both changed the same words, whose two versions are in the text. */
  readonly twice: boolean
  /** What the person just undid or did again: the text before it, until they do something else. */
  readonly back: { readonly before: string } | null
  /** The last change could not be undone, or done again, since others changed the same words. */
  readonly stuck: 'undo' | 'redo' | null
  /** Where each place of the text before this change is now; `null` when the person typed it. */
  readonly moved: { readonly from: string; readonly to: string } | null
}

type Chosen = () => readonly [number, number] | null
const notChosen: Chosen = () => null

/** One change of the person, which can be undone whatever others wrote since. */
type Edit = {
  readonly was: string
  readonly now: string
  /** The piece that was open before it. */
  readonly open: Open | null
  /** Where it wrote or removed letters, so that the next key goes on with it. */
  readonly typed: { readonly at: number; readonly size: number } | null
}

/** The letters a key wrote or removed in one place. */
function typedIn(was: string, now: string): Edit['typed'] {
  const { at, removed, added } = differs(was, now)
  if (removed + added !== 1) return null
  return { at, size: added - removed }
}

/** The one place where two texts differ, and how much is in it on each side. */
export function differs(was: string, now: string) {
  let at = 0
  while (at < was.length && at < now.length && was[at] === now[at]) at++
  let same = 0
  while (same < Math.min(was.length, now.length) - at && was.at(-1 - same) === now.at(-1 - same))
    same++
  return { at, removed: was.length - same - at, added: now.length - same - at }
}

/** The piece as it was before a change, with the cursor where the change began. */
function openBefore(open: Open | null, was: string, now: string): Open | null {
  if (open === null) return null
  const { at, removed } = differs(was, now)
  const place = Math.max(0, Math.min(open.end - open.start, at + removed - open.start))
  return { ...open, caret: [place, place] }
}

/** How long after the last key a text is saved. */
export const TYPING_MS = 800
/** How much of a sentence that undo brings back says it is another version of one others wrote there. */
const VERSION = 0.5
/** How many changes can be undone. */
const UNDOS = 200
const RETRY_MS = [2000, 5000, 15_000, 30_000] as const

/** The failures that pass: the same save is sent again. */
const passes = (failure: ClientFailure) =>
  failure._tag === 'NetworkFailed' ||
  failure._tag === 'UnexpectedResponse' ||
  failure._tag === 'StorageUnavailable' ||
  failure._tag === 'ThingChanged' ||
  failure._tag === 'Unauthenticated'

export function createDraft(ports: DraftPorts, start: ServerText, kept: KeptDraft | null = null) {
  /** The last text Wica is known to hold. */
  let base = kept?.base ?? start.text
  let save: Save | null = kept?.save ?? null
  /** Whether `save` waits for its answer now. */
  let busy = false
  let reading = false
  /** The newest version the shelf said there is. */
  let told = start.version
  let tries = 0
  let callOff: (() => void) | null = null
  const listeners = new Set<() => void>()
  let state: DraftState = {
    text: kept?.text ?? start.text,
    open: null,
    version: start.version,
    saving: 'saved',
    refused: null,
    others: null,
    twice: false,
    back: null,
    stuck: null,
    moved: null,
  }
  /** Whether two versions of the same words were ever in the text, one of which undo may bring back. */
  let doubled = false

  const undoing: Edit[] = []
  let redoing: Edit[] = []
  /** What is chosen in the field now, which only the page knows. */
  let chosen: Chosen = notChosen

  const dirty = () => save !== null || state.text !== base
  const show = (change: Partial<DraftState>) => {
    state = { ...state, ...change }
    ports.keep(dirty() ? { base, text: state.text, save } : null)
    for (const listener of listeners) listener()
  }
  const wait = (task: () => void, ms: number) => {
    callOff?.()
    callOff = ports.later(() => {
      callOff = null
      task()
    }, ms)
  }

  /**
   * Takes `now` as what Wica holds. `mine` is what of the person's was in it already, so that only
   * what others wrote is new.
   */
  function take(now: ServerText, mine: string, twice: boolean) {
    const merged = brought(mine, state.text, now.text, state.open, chosen())
    const theirs = now.text !== mine
    const before = state.others?.before ?? state.text
    base = now.text
    doubled ||= twice || merged.twice
    show({
      text: merged.text,
      open: merged.text === state.text ? state.open : merged.open,
      version: now.version,
      twice: state.twice || twice || merged.twice,
      others: theirs ? { before, by: now.by } : state.others,
      back: state.back && { before: mergeTexts(state.text, state.back.before, merged.text).text },
      moved: merged.text === state.text ? null : { from: state.text, to: merged.text },
    })
  }

  function failed(failure: ClientFailure, again: () => void) {
    if (!passes(failure)) return show({ refused: failure, saving: 'waiting' })
    show({ saving: 'waiting' })
    wait(again, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]!)
  }

  async function send(): Promise<void> {
    if (busy || reading || state.refused !== null) return
    if (save === null) {
      if (state.text === base) return void (state.saving === 'saved' || show({ saving: 'saved' }))
      save = { was: base, text: state.text, action: ports.newId() }
    }
    const sent = save
    busy = true
    callOff?.()
    callOff = null
    show({ saving: 'saving' })
    const answer = await ports.save(sent)
    busy = false
    if (!answer.ok) return failed(answer.failure, () => void send())
    tries = 0
    save = null
    told = Math.max(told, answer.value.version)
    take(answer.value, sent.text, answer.value.twice)
    next()
  }

  async function read(): Promise<void> {
    if (busy || reading || save !== null || state.refused !== null) return
    reading = true
    const answer = await ports.read()
    reading = false
    if (!answer.ok) return failed(answer.failure, next)
    tries = 0
    if (answer.value.version > state.version) take(answer.value, base, false)
    told = Math.max(told, answer.value.version)
    next()
  }

  /** What is left to do once nothing is on its way. */
  function next() {
    if (save !== null) return void send()
    if (told > state.version) return void read()
    if (state.text === base) return void (state.saving === 'saved' || show({ saving: 'saved' }))
    show({ saving: 'typing' })
    wait(() => void send(), TYPING_MS)
  }

  /** The person changed the text, and the piece they write in with it. */
  function put(text: string, open: Open | null, undone: Partial<DraftState> = {}) {
    const done = { back: null, stuck: null, moved: null, ...undone }
    if (text === state.text) return void (open === state.open || show({ open, ...done }))
    // What others wrote stays told apart from what the person writes after it.
    const others =
      state.others === null
        ? null
        : { ...state.others, before: mergeTexts(state.text, state.others.before, text).text }
    show({ text, open, others, ...done, ...(busy ? {} : { saving: 'typing' }) })
    if (!busy && !reading) wait(() => void send(), TYPING_MS)
  }
  function edit(text: string, open: Open | null) {
    if (text !== state.text) {
      const typed = typedIn(state.text, text)
      const last = undoing.at(-1)
      const letter = typed === null ? '' : (typed.size > 0 ? text : state.text)[typed.at]!
      // The letters of a word go together.
      const goesOn =
        typed !== null &&
        last?.typed != null &&
        last.now === state.text &&
        last.typed.size === typed.size &&
        typed.at === last.typed.at + (typed.size > 0 ? 1 : -1) &&
        letter.trim() !== ''
      if (goesOn) undoing[undoing.length - 1] = { ...last!, now: text, typed }
      else
        undoing.push({
          was: state.text,
          now: text,
          open: openBefore(state.open, state.text, text),
          typed,
        })
      if (undoing.length > UNDOS) undoing.shift()
      redoing = []
    }
    put(text, open)
  }
  /** Whether undoing `last` puts a version of some words beside another one. */
  function bringsVersion(last: Edit, text: string): boolean {
    const others = doubled ? sentencesOf(state.text) : newSentences(last.now, state.text)
    return holdsBoth(text, newSentences(state.text, text), others, VERSION)
  }
  /** Takes back the last change of `from`, keeping what others wrote since. */
  function back(from: Edit[], to: Edit[], which: 'undo' | 'redo'): boolean {
    for (let last = from.pop(); last !== undefined; last = from.pop()) {
      // A piece opened and left empty changed nothing.
      if (last.was === last.now) continue
      const merged = mergeTexts(last.now, last.was, state.text)
      // The person sees what could not be undone before anything older is.
      if (merged.clash || merged.text === state.text) {
        show({ stuck: which, back: null, moved: null })
        return false
      }
      const twice = merged.twice || bringsVersion(last, merged.text)
      doubled ||= twice
      const caret = last.open?.caret ?? [0, 0]
      const open =
        last.open === null || merged.text === last.was
          ? last.open
          : followed(last.was, merged.text, last.open, caret)
      // Doing it again goes on where the change is, and not where the person was when they undid it.
      const again = open && followed(merged.text, state.text, open, open.caret ?? [0, 0])
      to.push({
        was: state.text,
        now: merged.text,
        open: openBefore(again, state.text, merged.text),
        typed: null,
      })
      const end = open === null ? 0 : open.end - open.start
      put(merged.text, open === null ? null : { ...open, caret: open.caret ?? [end, end] }, {
        back: { before: state.text },
        twice: state.twice || twice,
      })
      return true
    }
    return false
  }
  /** Leaves the piece; an empty one leaves no hole, and goes with what emptied it. */
  function shut() {
    if (state.open === null) return
    const text = closed(state.text, state.open)
    const last = undoing.at(-1)
    if (text !== state.text && last?.now === state.text)
      undoing[undoing.length - 1] = { ...last, now: text, typed: null }
    put(text, null)
  }

  if (kept !== null) {
    // Wica may hold more than this device knew: the answer to the save says it.
    if (save === null && start.text !== base) take(start, base, false)
    void Promise.resolve().then(next)
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** The person changed the text elsewhere than in the piece they write in. */
    type: (text: string) => edit(text, state.open),
    /** Gives the page's way to say what is chosen in the field. */
    chooses: (tell: Chosen) => void (chosen = tell),
    /** Opens the paragraph from `from` to `to`, or an empty place when they are the same. */
    open(from: number, to: number, caret: number) {
      const was = state.text
      const after = state.open !== null && from >= state.open.end
      shut()
      const by = after ? state.text.length - was.length : 0
      put(state.text, { start: from + by, end: to + by, caret: [caret, caret] })
    },
    /** The open piece says `words` now. */
    write(words: string, caret: Open['caret']) {
      if (state.open === null) return
      const done = written(state.text, state.open, words, caret)
      edit(done.text, done.open)
    },
    /** Joins the open piece to the paragraph before it. */
    join() {
      const done = state.open === null ? null : joined(state.text, state.open)
      if (done !== null) edit(done.text, done.open)
      return done !== null
    },
    shut,
    undo: () => back(undoing, redoing, 'undo'),
    redo: () => back(redoing, undoing, 'redo'),
    /** Saves now, such as when the person leaves the text. */
    flush: () => void send(),
    /** The shelf says the text is at `version`. */
    heard(version: number) {
      if (version <= told) return
      told = version
      if (!busy && !reading && callOff === null) next()
      else if (!busy && save === null) void read()
    },
    /** The text came another way, such as an earlier version brought back. */
    brought(now: ServerText) {
      if (now.version <= state.version) return
      told = Math.max(told, now.version)
      take(now, base, false)
      show({ others: null })
      next()
    },
    /** The person saw what others changed. */
    seen: () => show({ others: null, twice: false, back: null, stuck: null, moved: null }),
    /** Tries again what was refused or waits. */
    retry() {
      tries = 0
      show({ refused: null })
      next()
    },
    /** Gives up what Wica did not take. */
    drop() {
      callOff?.()
      save = null
      show({ text: base, open: null, refused: null, saving: 'saved', moved: null })
    },
    dirty,
  }
}

export type Draft = ReturnType<typeof createDraft>
