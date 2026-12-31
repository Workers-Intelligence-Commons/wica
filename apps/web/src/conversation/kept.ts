// What this browser keeps of a conversation because Wica's journal does not hold it: the message
// the person began and did not send, the messages they sent that the Wicamarade has not read yet,
// what they changed on a sheet that still waits, what the crab of a paused Wicamarade does during its
// break, and what the person typed in a text of the shelf that Wica did not take yet. Signing out
// forgets it all.

import type { Item, Part } from '@workers-intelligence-commons/wica-client'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import {
  afterSending,
  type Comments,
  NO_COMMENTS,
  putBack,
  withWords,
  type Written,
} from '../composer/comments.ts'
import { writerOf } from './view.ts'

const PREFIX = 'wica:kept:'
const draftKey = (place: string) => `${PREFIX}draft:${place}`
const commentsKey = (place: string) => `${PREFIX}comments:${place}`
const formKey = (place: string) => `${PREFIX}form:${place}`
const sentKey = (conversationId: string) => `${PREFIX}sent:${conversationId}`
const editsKey = (conversationId: string) => `${PREFIX}edits:${conversationId}`
const textKey = (thing: string, slot: string) => `${PREFIX}thing:${thing}:${slot}`
const pauseKey = (conversationId: string) => `${PREFIX}pause:${conversationId}`

const read = (key: string): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

/**
 * Keeps `value`, or forgets the key with `null`; a browser that refuses to keep keeps nothing, and
 * `false` says so.
 */
const write = (key: string, value: string | null): boolean => {
  try {
    if (typeof localStorage === 'undefined') return false
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    return true
  } catch {
    // The page goes on without it.
    return false
  }
}

const readJson = <T>(key: string, none: T): T => {
  try {
    const value = read(key)
    return value === null ? none : (JSON.parse(value) as T)
  } catch {
    return none
  }
}

/** The place of the draft of a conversation that does not exist yet. */
export const NEW_DRAFT = 'new'

/** The message begun in `place`, a conversation's id or `NEW_DRAFT`. */
export const draftOf = (place: string): string => read(draftKey(place)) ?? ''

/** A message of a place on its way to Wica, whose answer has not come yet. */
export type Flight = { readonly sent: Written; readonly done: Promise<void> }
const flights = new Map<string, Flight>()

/** The message sent from `place` that is still on its way, wherever its field went meanwhile. */
export const flightOf = (place: string): Flight | undefined => flights.get(place)

/** Remembers that `sent` is on its way from `place` until `done` settles. */
export async function whileSent(place: string, sent: Written, done: Promise<void>): Promise<void> {
  const flight = { sent, done }
  flights.set(place, flight)
  const release = holdPlace(place)
  const landed = () => {
    release()
    if (flights.get(place) === flight) flights.delete(place)
  }
  try {
    await done
  } catch (failure) {
    landed()
    // A field of the page takes the words back itself; with none, they stand before those written since.
    if (!isHeld(place)) keepWritten(place, putBack(sent, writtenIn(place)))
    changed()
    throw failure
  }
  landed()
  // What the person began to write since, or what came there meanwhile, stays.
  keepWritten(place, afterSending(sent, writtenIn(place)))
}

export const keepDraft = (place: string, text: string) =>
  write(draftKey(place), text.trim() === '' ? null : text)

/** The passages the message begun in `place` comments on (ADR 0073). */
export const commentsOf = (place: string): Comments =>
  unkept.get(place) ?? readJson(commentsKey(place), NO_COMMENTS)

/** The passages that the browser refused to keep, which the page holds until it closes. */
const unkept = new Map<string, Comments>()

/** Those who show the passages of a place, which another tab or the end of a send may change. */
const commenting = new Map<string, Set<(comments: Comments) => void>>()

export function keepComments(place: string, { before, about }: Comments) {
  const comments = { before, about }
  const isKept = write(
    commentsKey(place),
    before.length === 0 && about === null ? null : JSON.stringify(comments),
  )
  if (isKept) unkept.delete(place)
  else unkept.set(place, comments)
  for (const listener of commenting.get(place) ?? []) listener(comments)
}

/** Calls `listener` when the passages of `place` change, on this page or in another tab. */
export function onComments(place: string, listener: (comments: Comments) => void): () => void {
  const here = commenting.get(place) ?? new Set()
  commenting.set(place, here.add(listener))
  const heard = (event: StorageEvent) => {
    if (event.key === commentsKey(place) || event.key === null) listener(commentsOf(place))
  }
  window.addEventListener('storage', heard)
  return () => {
    here.delete(listener)
    window.removeEventListener('storage', heard)
  }
}

/** The whole message begun in `place`: its passages, and the words of its field. */
export const writtenIn = (place: string): Written => ({
  comments: commentsOf(place),
  field: draftOf(place),
})

export function keepWritten(place: string, { comments, field }: Written) {
  keepComments(place, comments)
  keepDraft(place, field)
}

/** The keys of this browser that start with `prefix`, without it. */
function placesUnder(prefix: string): readonly string[] {
  try {
    if (typeof localStorage === 'undefined') return []
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
  } catch {
    return []
  }
}

/** The place of the words begun for the story `key`, which go to `room` once the story is gone. */
export const storyDraft = (room: string, key: string) => `story:${encodeURIComponent(room)}:${key}`

/** The words begun for stories, each with the room they are for. */
export const storyDrafts = (): readonly { readonly place: string; readonly room: string }[] =>
  placesUnder(draftKey('story:')).map((rest) => ({
    place: `story:${rest}`,
    room: decodeURIComponent(rest.slice(0, rest.indexOf(':'))),
  }))

const lockOf = (place: string) => `wica:words:${place}`
/** `null` where the browser has none, such as on a page served without encryption. */
const locks = () => (typeof navigator === 'undefined' ? null : (navigator.locks ?? null))

/** Tells the other pages of this browser that this one holds the words of `place`, until released. */
function holdPlace(place: string): () => void {
  let release: (() => void) | undefined
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  void locks()
    ?.request(lockOf(place), { mode: 'shared' }, () => released)
    .catch(() => undefined)
  return () => release?.()
}

/** Runs `move` once no page of this browser holds the words of `place`. */
export const onceFree = (place: string, move: () => void): Promise<void> => {
  const all = locks()
  if (all === null) return Promise.resolve(move())
  return all.request(lockOf(place), () => move()).then(() => undefined)
}

/** The fields on the page, by the place of their draft. */
const fields = new Map<string, Set<() => void>>()
const waiting = new Set<() => void>()
const changed = () => {
  for (const listener of waiting) listener()
}

/** Calls `listener` when a field leaves the page or its message could not be sent. */
export function onDraftLeft(listener: () => void): () => void {
  waiting.add(listener)
  return () => void waiting.delete(listener)
}

/** Says that a field for `place` is on the page; `meet` has it take in what is kept there. */
export function fieldOn(place: string, meet: () => void): () => void {
  const here = fields.get(place) ?? new Set()
  fields.set(place, here.add(meet))
  const release = holdPlace(place)
  return () => {
    here.delete(meet)
    release()
    changed()
  }
}

/** Calls `listener` when another tab changes the message begun in `place`. */
export function onDraftElsewhere(place: string, listener: () => void): () => void {
  const heard = (event: StorageEvent) => {
    if (event.key === draftKey(place) || event.key === null) listener()
  }
  window.addEventListener('storage', heard)
  return () => window.removeEventListener('storage', heard)
}

/** Whether the words of `place` are in a field of the page, or on their way to Wica. */
export const isHeld = (place: string) => (fields.get(place)?.size ?? 0) > 0 || flights.has(place)

/**
 * Moves the words begun in `place` to the message begun in `room` (`withWords`). It answers
 * whether that field was on the page, where the person sees them come.
 */
export function moveDraft(place: string, room: string): boolean {
  const words = draftOf(place)
  if (words === '') return true
  keepDraft(place, '')
  keepWritten(room, withWords(writtenIn(room), words))
  const open = [...(fields.get(room) ?? [])]
  for (const meet of open) meet()
  return open.length > 0
}

/** Puts a message that did not leave back in the message begun in `room`, before what is there. */
export function giveBack(room: string, text: string) {
  const stretches = stretchesOf(text)
  const last = stretches.at(-1)!
  const sent = { comments: { before: stretches.slice(0, -1), about: last.about }, field: last.text }
  keepWritten(room, putBack(sent, writtenIn(room)))
  for (const meet of fields.get(room) ?? []) meet()
}

/** What the person began to fill in for a request, by the name of each part. */
export const formOf = (place: string): Readonly<Record<string, unknown>> =>
  readJson<Record<string, unknown>>(formKey(place), {})

export const keepForm = (place: string, form: Readonly<Record<string, unknown>> | null) =>
  write(formKey(place), form === null ? null : JSON.stringify(form))

/** The requests with a form begun. */
export const formPlaces = (): readonly string[] => placesUnder(formKey(''))

/**
 * A message Wica took, the last item the conversation held when the person sent it, and the branch
 * of the conversation it was sent in (absent from what an earlier version of this page kept).
 */
export type Sent = {
  readonly id: string
  readonly text: string
  readonly after: string | null
  readonly branch?: string
  readonly files?: readonly Part[]
}

export const sentOf = (conversationId: string): readonly Sent[] =>
  readJson<readonly Sent[]>(sentKey(conversationId), [])

export const keepSent = (conversationId: string, sent: readonly Sent[]) =>
  write(sentKey(conversationId), sent.length === 0 ? null : JSON.stringify(sent))

/** The words of a message `me` may have written: Wica names who writes where it is not theirs. */
const words = (item: Item, me: string | null) =>
  item.kind === 'message' || (item.kind === 'agent_message' && me !== null && writerOf(item) === me)
    ? item.parts
        .flatMap((p) => (p.type === 'text' ? [p.text] : []))
        .join('\n')
        .trim()
    : null

/**
 * The messages of `sent` the conversation does not hold yet, oldest first. Each is looked for after
 * the item it followed, and one item accounts for one message, so the same words sent twice wait
 * twice. A conversation rewritten since no longer holds that item, and the message with it: a
 * message sent in another branch than `branch`, the one shown now, belongs to a version the person
 * left, so it is not waiting here (ADR 0061).
 */
export function notReadYet(
  sent: readonly Sent[],
  items: readonly Item[],
  branch: string,
  me: string | null = null,
): readonly Sent[] {
  const found = new Set<string>()
  return sent.filter((message) => {
    if (message.branch !== undefined && message.branch !== branch) return false
    const from = message.after === null ? -1 : items.findIndex((i) => i.id === message.after)
    if (message.after !== null && from === -1) return false
    const item = items
      .slice(from + 1)
      .find((i) => !found.has(i.id) && words(i, me) === message.text.trim())
    if (item === undefined) return true
    found.add(item.id)
    return false
  })
}

/** What the crab of a paused conversation does during this break, drawn when it began. */
export const pauseOf = (conversationId: string): string | null => read(pauseKey(conversationId))

/** Keeps what the crab does during this break, or forgets it with `null` once the break ends. */
export const keepPause = (conversationId: string, activity: string | null) =>
  write(pauseKey(conversationId), activity)

/**
 * What the person changed on the sheet of the call `callId` and did not answer yet, `null` for
 * nothing: a sheet waits as the draft of a message does.
 */
export function editsOf(conversationId: string, callId: string): Edits | null {
  const kept = readJson<{ callId?: string; changes?: Edits } | null>(editsKey(conversationId), null)
  return kept?.callId === callId ? (kept.changes ?? null) : null
}

type Edits = Readonly<Record<string, unknown>>

export const keepEdits = (conversationId: string, callId: string, changes: Edits | null) =>
  write(editsKey(conversationId), changes === null ? null : JSON.stringify({ callId, changes }))

/**
 * What the person typed in a text of the shelf and Wica did not take yet (ADR 0073), by `slot`: each
 * tab keeps its own, so that two of them writing in one text keep both.
 */
export const keptText = <T>(thing: string, slot: string): T | null =>
  readJson<T | null>(textKey(thing, slot), null)

export const keepText = (thing: string, slot: string, draft: object | null) =>
  write(textKey(thing, slot), draft === null ? null : JSON.stringify(draft))

/** The slots that keep something of a text. */
export function slotsOf(thing: string): readonly string[] {
  const prefix = textKey(thing, '')
  try {
    if (typeof localStorage === 'undefined') return []
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
  } catch {
    return []
  }
}
