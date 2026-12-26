// What the person has seen of their conversations, which their account keeps (ADR 0072). This page
// counts it at once and tells Wica afterwards; until Wica gives it back in the person's index, it
// waits here and in the browser, so that a network that fails or a page that closes loses nothing.

import {
  mergeSeen,
  SEEN_MARKS_MAX,
  type SeenMark,
} from '@workers-intelligence-commons/wica-client/api'

/** How long marks wait for each other before they go together. */
const TOGETHER_MS = 300
/** The wait after a save that failed, doubled each time up to the longest. */
const RETRY_MS = 2000
const LONGEST_RETRY_MS = 60_000

export type Seen = {
  /** What was seen of `journal`, here or on another device; `null` when nothing counted it yet. */
  readonly of: (journal: string) => SeenMark | null
  /** Counts more as seen, at once here and soon everywhere. */
  readonly mark: (mark: SeenMark) => void
  /** What the account keeps, as the person's index gives it. */
  readonly follow: (rows: readonly SeenMark[]) => void
  readonly subscribe: (listener: () => void) => () => void
  /** Tries now what waits, such as when the network comes back. */
  readonly flush: () => void
  readonly stop: () => void
}

type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

const covers = (whole: SeenMark | undefined, part: SeenMark): boolean => {
  if (whole === undefined) return false
  const both = mergeSeen(whole, part)
  return both.upTo === whole.upTo && both.alone.length === whole.alone.length
}

const isMark = (it: unknown): it is SeenMark =>
  typeof (it as SeenMark | null)?.journal === 'string' &&
  Number.isSafeInteger((it as SeenMark).upTo) &&
  Array.isArray((it as SeenMark).alone)

export function createSeen(options: {
  readonly person: string
  /** Saves marks in the person's account; `retry` says whether a failure may pass. */
  readonly save: (
    marks: readonly SeenMark[],
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly retry: boolean }>
  readonly storage: Kept | undefined
}): Seen {
  const { save, storage } = options
  /** Each journal has its own place, so that two pages of one browser never undo each other. */
  const prefix = `wica:seen-unsaved:${options.person}:`
  const account = new Map<string, SeenMark>()
  /** What `of` gives, the same object as long as it says the same. */
  const shown = new Map<string, SeenMark>()
  /** What the account does not give back yet. */
  const here = new Map<string, SeenMark>()
  /** Those of `here` that Wica has not taken yet. */
  const unsaved = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let saving = false
  let failures = 0
  let stopped = false

  /** Reads what a page of this browser has not saved yet; a storage that fails holds nothing. */
  const stored = (journal: string): SeenMark | undefined => {
    try {
      const kept: unknown = JSON.parse(storage?.getItem(prefix + journal) ?? 'null')
      return isMark(kept) && kept.journal === journal ? kept : undefined
    } catch {
      return undefined
    }
  }
  const store = (mark: SeenMark) => {
    try {
      storage?.setItem(prefix + mark.journal, JSON.stringify(mark))
    } catch {
      // A full or closed storage only means that this mark does not outlive the page.
    }
  }
  /** Forgets what is stored of a journal once `mark` holds it all. */
  const unstore = (mark: SeenMark) => {
    const kept = stored(mark.journal)
    if (kept !== undefined && covers(mark, kept)) storage?.removeItem(prefix + mark.journal)
  }
  const compute = (journal: string) => {
    const mine = here.get(journal)
    const kept = account.get(journal)
    const whole = mine === undefined ? kept : mergeSeen(kept ?? null, mine)
    const before = shown.get(journal)
    if (whole === undefined) shown.delete(journal)
    else if (before === undefined || !covers(before, whole) || !covers(whole, before))
      shown.set(journal, whole)
  }
  const changed = () => {
    for (const journal of new Set([...shown.keys(), ...account.keys(), ...here.keys()]))
      compute(journal)
    for (const listener of listeners) listener()
  }

  for (let i = 0; i < (storage?.length ?? 0); i++) {
    const name = storage?.key(i)
    if (!name?.startsWith(prefix)) continue
    const mark = stored(name.slice(prefix.length))
    if (mark === undefined) continue
    here.set(mark.journal, mark)
    unsaved.add(mark.journal)
  }
  changed()

  const soon = (ms: number) => {
    if (stopped || unsaved.size === 0) return
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), ms)
  }
  async function flush() {
    clearTimeout(timer)
    if (saving || stopped || unsaved.size === 0) return
    saving = true
    const sent = [...unsaved].slice(0, SEEN_MARKS_MAX).flatMap((journal) => here.get(journal) ?? [])
    const saved = await save(sent).catch(() => ({ ok: false, retry: true }) as const)
    saving = false
    if (saved.ok || !saved.retry) {
      failures = 0
      for (const mark of sent) {
        if (here.get(mark.journal) === mark) unsaved.delete(mark.journal)
        unstore(mark)
      }
      soon(TOGETHER_MS)
    } else soon(Math.min(LONGEST_RETRY_MS, RETRY_MS * 2 ** failures++))
  }

  soon(TOGETHER_MS)
  return {
    of: (journal) => shown.get(journal) ?? null,
    mark(mark) {
      const { journal } = mark
      if (covers(shown.get(journal), mark)) return
      const mine = mergeSeen(here.get(journal) ?? null, mark)
      here.set(journal, mine)
      unsaved.add(journal)
      store(mergeSeen(stored(journal) ?? null, mine))
      changed()
      if (failures === 0) soon(TOGETHER_MS)
    },
    follow(rows) {
      account.clear()
      for (const row of rows) account.set(row.journal, row)
      for (const [journal, mark] of here)
        if (covers(account.get(journal), mark)) {
          here.delete(journal)
          unsaved.delete(journal)
          unstore(account.get(journal)!)
        }
      changed()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    flush: () => void flush(),
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
}

/** Where an earlier Wica counted, in this browser, the replies read in a room (ADR 0072). */
const countKey = (conversationId: string) => `wica:seen:${conversationId}`

/** That count, or `null` when there is none. */
export function countOfBefore(conversationId: string): number | null {
  if (typeof localStorage === 'undefined') return null
  const count = Number.parseInt(localStorage.getItem(countKey(conversationId)) ?? '', 10)
  return Number.isNaN(count) ? null : count
}

/** Forgets it, once the account counts for it. */
export const forgetCountOfBefore = (conversationId: string) =>
  localStorage.removeItem(countKey(conversationId))
