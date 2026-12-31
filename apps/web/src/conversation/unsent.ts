// The messages written while Wica was out of reach (ADR 0105): kept in this browser under the person
// who wrote them, shown in their conversation, and sent once Wica answers. Those of a conversation leave
// in the order they were written, and none waits for another conversation. Signing out forgets them
// with everything else of the person.

import {
  type ClientFailure,
  isPassing,
  type ReasoningLevel,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { useMemo, useSyncExternalStore } from 'react'
import { keepSent, type Sent, sentOf } from './kept.ts'

export type Unsent = {
  /** What Wica knows the message by, so that one sent again arrives once. */
  readonly id: string
  readonly person: string
  readonly room: string
  readonly text: string
  readonly model?: string
  readonly reasoning?: ReasoningLevel
  /** When it was written, in milliseconds, which is its place among the others. */
  readonly at: number
  /** The last item and the branch the conversation held then, as `Sent` keeps them. */
  readonly after: string | null
  readonly branch: string
  /** The last item of the conversation and of each seat drawn then: it answers nothing newer. */
  readonly seen: readonly string[]
  /** It was sent and Wica did not say it took it: it may have arrived. */
  readonly lost?: true
  /** Why Wica did not take it; it then waits for the person. */
  readonly refused?: ClientFailure
}

const PREFIX = 'wica:unsent:'
const keyOf = ({ person, id }: Pick<Unsent, 'person' | 'id'>) => `${PREFIX}${person}:${id}`

const NONE: readonly Unsent[] = []
let known: readonly Unsent[] | null = null
/** The messages on their way now, which can no longer be taken back. */
let leaving: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()
const taking = new Set<(room: string, sent: Sent) => void>()

function readAll(): readonly Unsent[] {
  try {
    if (typeof localStorage === 'undefined') return NONE
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .flatMap((key) => {
        const text = localStorage.getItem(key)
        return text === null ? [] : [JSON.parse(text) as Unsent]
      })
      .toSorted((a, b) => a.at - b.at)
  } catch {
    return NONE
  }
}
const all = () => (known ??= readAll())

const changed = () => {
  known = null
  for (const tell of listeners) tell()
}

function subscribe(tell: () => void): () => void {
  // Nobody heard what other tabs did meanwhile.
  if (listeners.size === 0) known = null
  listeners.add(tell)
  // Another tab writes, takes back and sends them too.
  const heard = ({ key }: StorageEvent) => {
    if (key !== null && !key.startsWith(PREFIX)) return
    known = null
    tell()
  }
  window.addEventListener('storage', heard)
  return () => {
    listeners.delete(tell)
    window.removeEventListener('storage', heard)
  }
}

const isKept = (it: Unsent) => localStorage.getItem(keyOf(it)) !== null

/** Writes the message; `false` when the browser refuses to keep it. */
function put(it: Unsent): boolean {
  try {
    localStorage.setItem(keyOf(it), JSON.stringify(it))
  } catch {
    return false
  }
  changed()
  return true
}

/** Keeps a message until Wica answers, after those that wait; `false` when the browser cannot. */
export const keepUnsent = (message: Omit<Unsent, 'at'>): boolean =>
  put({ ...message, at: Math.max(Date.now(), (readAll().at(-1)?.at ?? 0) + 1) })

/** Forgets the message, taken back by the person or taken by Wica. */
export function dropUnsent(it: Unsent) {
  localStorage.removeItem(keyOf(it))
  changed()
}

/** Has a message Wica refused leave again. */
export const sendAgain = ({ refused: _refused, ...it }: Unsent) => put(it)

const waitingOf = (messages: readonly Unsent[], person: string) =>
  messages.filter((it) => it.person === person && it.refused === undefined)

/** Whether messages of the person wait in the room, which the next one follows. */
export const waitsIn = (person: string, room: string) =>
  waitingOf(readAll(), person).some((it) => it.room === room)

/** What the person wrote in `room` that Wica did not take, in the order it was written. */
export function useUnsent(person: string | null, room: string): readonly Unsent[] {
  const messages = useSyncExternalStore(subscribe, all, () => NONE)
  return useMemo(
    () => messages.filter((it) => it.person === person && it.room === room),
    [messages, person, room],
  )
}

/** The message `id`, while it is kept here. */
export const unsentBy = (id: string) => all().find((it) => it.id === id)

const NOTHING_LEAVES: ReadonlySet<string> = new Set()
/** The messages on their way now. */
export const useLeaving = () =>
  useSyncExternalStore(
    subscribe,
    () => leaving,
    () => NOTHING_LEAVES,
  )

/** Calls `listener` with each message Wica took, which its conversation does not hold yet. */
export function onTaken(listener: (room: string, sent: Sent) => void): () => void {
  taking.add(listener)
  return () => void taking.delete(listener)
}

export type SendingEnd =
  /** Nothing waits any more, or Wica is out of reach again. */
  | { readonly end: 'done' }
  /** Wica did not take one for now. */
  | { readonly end: 'later' }
  /** Nobody is signed in here any more, or someone else is: the messages wait for their person. */
  | { readonly end: 'signed-out'; readonly failure: ClientFailure }

// no translation: the name of a failure.
const SIGNED_OUT: ClientFailure = { _tag: 'Unauthenticated' }

async function sendAll(
  client: WicaClient,
  person: string,
  room: string,
  onRefused: (it: Unsent) => void,
): Promise<SendingEnd> {
  for (;;) {
    const next = waitingOf(readAll(), person).find((it) => it.room === room)
    if (next === undefined || client.connection.status() === 'lost') return { end: 'done' }
    const { id, text, model, reasoning, after, branch, seen, lost } = next
    // Kept before it leaves: a page closed meanwhile does not know whether it arrived.
    const tried = { ...next, lost: true as const }
    leaving = new Set([...leaving, id])
    put(tried)
    const sent = await client.send(room, {
      parts: [{ type: 'text', text }],
      id,
      as: person,
      ...(model === undefined ? {} : { model }),
      ...(reasoning === undefined ? {} : { reasoning }),
      seen,
      ...(lost === undefined ? {} : { again: true }),
    })
    leaving = new Set([...leaving].filter((it) => it !== id))
    // The person signed out meanwhile, and nothing of theirs is written again.
    if (!isKept(next)) {
      changed()
      continue
    }
    if (sent.ok) {
      const taken = { id, text, after, branch }
      keepSent(room, [...sentOf(room), taken])
      for (const tell of taking) tell(room, taken)
      dropUnsent(next)
      continue
    }
    const { failure } = sent
    changed()
    if (isPassing(failure)) return { end: 'later' }
    if (failure._tag === 'Unauthenticated') return { end: 'signed-out', failure }
    // Wica may refuse the room to whoever is signed in now, before it reads who wrote the message.
    const session = await client.session()
    if (!isKept(next)) continue
    if (!session.ok && session.failure._tag !== 'Unauthenticated') return { end: 'later' }
    if (!session.ok || session.value.personId !== person)
      return { end: 'signed-out', failure: SIGNED_OUT }
    const refused = { ...tried, refused: failure }
    put(refused)
    onRefused(refused)
  }
}

const last = new Map<string, Promise<unknown>>()

/**
 * Sends what the person wrote in `room` while Wica was out of reach, one message after the other. One
 * tab does it at a time, where the browser can tell; elsewhere, Wica takes each message once all the
 * same.
 */
export function sendUnsent(
  client: WicaClient,
  person: string,
  room: string,
  onRefused: (it: Unsent) => void,
): Promise<SendingEnd> {
  const run = () => sendAll(client, person, room, onRefused)
  const alone = () => navigator.locks?.request(`wica:unsent:${room}`, run) ?? run()
  const sending = (last.get(room) ?? Promise.resolve()).then(alone)
  last.set(
    room,
    sending.catch(() => undefined),
  )
  return sending
}

/** The wait before trying again what Wica did not take for now. */
const AGAIN_MS = 10_000

/**
 * Has what the person wrote leave by itself, each conversation apart, until the function it returns
 * is called: one that Wica does not take, or does not answer, delays no other.
 */
export function sendWaiting(options: {
  readonly client: WicaClient
  readonly person: string
  readonly onRefused: (it: Unsent) => void
  /** Said once for all the conversations tried together. */
  readonly onSignedOut: (failure: ClientFailure) => void
  readonly againMs?: number
}): () => void {
  const { client, person, onRefused, onSignedOut, againMs = AGAIN_MS } = options
  let isHere = true
  let isTold = false
  /** The conversations being sent, each with the wait before its next try. */
  const rooms = new Map<string, ReturnType<typeof setTimeout> | null>()
  /** How many messages waited where the person was signed out: only another number is tried. */
  const stopped = new Map<string, number>()
  const waitingIn = (room: string) =>
    waitingOf(all(), person).filter((it) => it.room === room).length
  const go = async (room: string) => {
    const sent = await sendUnsent(client, person, room, onRefused)
    if (!isHere) return
    if (sent.end === 'later') {
      rooms.set(
        room,
        setTimeout(() => void go(room), againMs),
      )
      return
    }
    rooms.delete(room)
    if (sent.end === 'signed-out') {
      stopped.set(room, waitingIn(room))
      if (!isTold) onSignedOut(sent.failure)
      isTold = true
    }
    // One may have been written as the last one left.
    else if (client.connection.status() !== 'lost') look()
  }
  const look = () => {
    for (const { room } of waitingOf(all(), person)) {
      if (rooms.has(room) || stopped.get(room) === waitingIn(room)) continue
      stopped.delete(room)
      rooms.set(room, null)
      isTold = false
      void go(room)
    }
  }
  const unsubscribe = subscribe(look)
  look()
  return () => {
    isHere = false
    unsubscribe()
    for (const timer of rooms.values()) if (timer !== null) clearTimeout(timer)
  }
}
