// What this browser keeps of a conversation because Wica's journal does not hold it: the message
// the person began and did not send, the messages they sent that the Wicamarade has not read yet,
// what the crab of a paused Wicamarade does during its break, and what the person typed in a text of
// the shelf that Wica did not take yet. Signing out forgets it all.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { type Comments, NO_COMMENTS } from '../composer/comments.ts'

const PREFIX = 'wica:kept:'
const draftKey = (place: string) => `${PREFIX}draft:${place}`
const commentsKey = (place: string) => `${PREFIX}comments:${place}`
const sentKey = (conversationId: string) => `${PREFIX}sent:${conversationId}`
const textKey = (thing: string, slot: string) => `${PREFIX}thing:${thing}:${slot}`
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

export const keepDraft = (place: string, text: string) =>
  write(draftKey(place), text.trim() === '' ? null : text)

/** The passages the message begun in `place` comments on (ADR 0073). */
export const commentsOf = (place: string): Comments => readJson(commentsKey(place), NO_COMMENTS)

export const keepComments = (place: string, { before, about }: Comments) =>
  write(
    commentsKey(place),
    before.length === 0 && about === null ? null : JSON.stringify({ before, about }),
  )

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
