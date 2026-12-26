// What the person answered in a story, whose reply is no news (news.ts), kept by this browser.

import { useMemo, useSyncExternalStore } from 'react'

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
