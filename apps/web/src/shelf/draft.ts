// The text of the shelf the person is changing (ADR 0073). It keeps what they typed until Wica took
// it, on this device too, and brings in what others wrote meanwhile, so that no word is lost
// whatever comes first: a save, an answer, a change by a Wicamarade, or the network going away.
//
// A save says which text it started from. One that got no answer may have been taken all the same,
// so it is sent again as it was, under the same name, before anything typed after it. Pure of React
// and of the page, so that a test can drive it.

import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import type { SavedTextView, ThingWriter } from '@workers-intelligence-commons/wica-client/api'
import { mergeTexts } from '@workers-intelligence-commons/wica-client/merge'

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
  readonly version: number
  readonly saving: 'saved' | 'typing' | 'saving' | 'waiting'
  /** Why Wica will not take it; what was typed stays here. */
  readonly refused: ClientFailure | null
  /** What others changed since the person last looked: the text without it, and who wrote last. */
  readonly others: { readonly before: string; readonly by: ThingWriter } | null
  /** Both changed the same words, whose two versions are in the text. */
  readonly twice: boolean
  /** Where each place of the text before this change is now; `null` when the person typed it. */
  readonly moved: { readonly from: string; readonly to: string } | null
}

/** How long after the last key a text is saved. */
export const TYPING_MS = 800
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
    version: start.version,
    saving: 'saved',
    refused: null,
    others: null,
    twice: false,
    moved: null,
  }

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
    const merged = mergeTexts(mine, state.text, now.text)
    const theirs = now.text !== mine
    const before = state.others?.before ?? state.text
    base = now.text
    show({
      text: merged.text,
      version: now.version,
      twice: state.twice || twice || merged.twice,
      others: theirs ? { before, by: now.by } : state.others,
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
    /** The person changed the text. */
    type(text: string) {
      if (text === state.text) return
      // What others wrote stays told apart from what the person writes after it.
      const others =
        state.others === null
          ? null
          : { ...state.others, before: mergeTexts(state.text, state.others.before, text).text }
      show({ text, others, moved: null, ...(busy ? {} : { saving: 'typing' }) })
      if (!busy && !reading) wait(() => void send(), TYPING_MS)
    },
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
    seen: () => show({ others: null, twice: false, moved: null }),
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
      show({ text: base, refused: null, saving: 'saved', moved: null })
    },
    dirty,
  }
}

export type Draft = ReturnType<typeof createDraft>
