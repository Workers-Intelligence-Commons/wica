// What this browser keeps of a conversation because Wica's journal does not hold it: the message
// the person began and did not send, the messages they sent that the Wicamarade has not read yet,
// and what the crab of a paused Wicamarade does during its break. Signing out forgets it all.

import type { Item } from '@workers-intelligence-commons/wica-client'

const PREFIX = 'wica:kept:'
const draftKey = (place: string) => `${PREFIX}draft:${place}`
const sentKey = (conversationId: string) => `${PREFIX}sent:${conversationId}`
const pauseKey = (conversationId: string) => `${PREFIX}pause:${conversationId}`

const read = (key: string): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Keeps `value`, or forgets the key with `null`; a browser that refuses to keep keeps nothing. */
const write = (key: string, value: string | null) => {
  try {
    if (typeof localStorage === 'undefined') return
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // The page goes on without it.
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
export type Flight = { readonly text: string; readonly done: Promise<void> }
const flights = new Map<string, Flight>()

/** The message sent from `place` that is still on its way, wherever its field went meanwhile. */
export const flightOf = (place: string): Flight | undefined => flights.get(place)

/** Remembers that `text` is on its way from `place` until `done` settles. */
export async function whileSent(place: string, text: string, done: Promise<void>): Promise<void> {
  const flight = { text, done }
  flights.set(place, flight)
  try {
    await done
  } finally {
    if (flights.get(place) === flight) flights.delete(place)
  }
}

export const keepDraft = (place: string, text: string) =>
  write(draftKey(place), text.trim() === '' ? null : text)

/**
 * A message Wica took, the last item the conversation held when the person sent it, and the branch
 * of the conversation it was sent in (absent from what an earlier version of this page kept).
 */
export type Sent = {
  readonly id: string
  readonly text: string
  readonly after: string | null
  readonly branch?: string
}

export const sentOf = (conversationId: string): readonly Sent[] =>
  readJson<readonly Sent[]>(sentKey(conversationId), [])

export const keepSent = (conversationId: string, sent: readonly Sent[]) =>
  write(sentKey(conversationId), sent.length === 0 ? null : JSON.stringify(sent))

const words = (item: Item) =>
  item.kind === 'message'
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
): readonly Sent[] {
  const found = new Set<string>()
  return sent.filter((message) => {
    if (message.branch !== undefined && message.branch !== branch) return false
    const from = message.after === null ? -1 : items.findIndex((i) => i.id === message.after)
    if (message.after !== null && from === -1) return false
    const item = items
      .slice(from + 1)
      .find((i) => !found.has(i.id) && words(i) === message.text.trim())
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

/** Forgets everything kept here, for a browser the person signs out of. */
export function forgetKept() {
  try {
    if (typeof localStorage === 'undefined') return
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const key of keys) if (key?.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch {
    // Nothing was kept.
  }
}
