// How many replies of a room the person has not read: Wica keeps no mark of what was read, so this
// browser counts the replies the person saw in each room. A room this browser never counted starts
// with everything read, so that the first visit does not flood the rooms with counts. It also keeps
// what the person answered in a story, whose reply is no news (news.ts).

import { useMemo, useSyncExternalStore } from 'react'

const key = (conversationId: string) => `wica:seen:${conversationId}`
const answeredKey = (conversationId: string) => `wica:answered:${conversationId}`

/** How many answers given in a story each room keeps: those whose reply may still come. */
const ANSWERS_KEPT = 20

const listeners = new Set<() => void>()
const listen = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const read = (name: string): string | null =>
  typeof localStorage === 'undefined' ? null : localStorage.getItem(name)
const write = (name: string, value: string) => {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(name, value)
  for (const listener of listeners) listener()
}

/** The replies seen in a room, or `null` when this browser never counted them. */
function seenReplies(conversationId: string): number | null {
  const value = Number.parseInt(read(key(conversationId)) ?? '', 10)
  return Number.isNaN(value) ? null : value
}

/** Counts `replies` as seen in the room. */
export const markSeen = (conversationId: string, replies: number) =>
  write(key(conversationId), String(replies))

/** Counts the replies up to `upTo` as seen, and those the person read further, elsewhere, still. */
export const markSeenUpTo = (conversationId: string, upTo: number) =>
  markSeen(conversationId, Math.max(upTo, seenReplies(conversationId) ?? 0))

/** The replies seen in a room, followed as they are read elsewhere on the page. */
export const useSeenReplies = (conversationId: string): number | null =>
  useSyncExternalStore(
    listen,
    () => seenReplies(conversationId),
    () => null,
  )

const answersIn = (kept: string | null): readonly string[] =>
  kept === null ? [] : kept.split('\n').filter(Boolean)

/** Keeps that the person answered this call, or sent this message, in a story. */
export const markAnswered = (conversationId: string, mark: string) =>
  write(
    answeredKey(conversationId),
    [...answersIn(read(answeredKey(conversationId))), mark].slice(-ANSWERS_KEPT).join('\n'),
  )

/** The calls and the messages the person answered in a story of this room. */
export function useAnswered(conversationId: string): readonly string[] {
  const kept = useSyncExternalStore(
    listen,
    () => read(answeredKey(conversationId)),
    () => null,
  )
  return useMemo(() => answersIn(kept), [kept])
}

/** The replies not read yet: none in a room never counted, or when replies were taken away. */
export const unreadOf = (replies: number, seen: number | null): number =>
  seen === null ? 0 : Math.max(0, replies - seen)
