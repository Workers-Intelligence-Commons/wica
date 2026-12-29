// The buttons of the person (ADR 0100), as Wica keeps them, and the presses that can still be taken
// back. A press waits here for a few seconds before its request leaves, whatever page the person
// goes to meanwhile, so that taking it back leaves nothing done.

import type { ButtonView, WicaClient } from '@workers-intelligence-commons/wica-client'
import { useSyncExternalStore } from 'react'

/** How long a press can be taken back. */
export const UNDO_MS = 6000
/** How long a button says that its request left. */
const SENT_MS = 1500

export type Press = 'undo' | 'sent'
type Held = {
  readonly timer: ReturnType<typeof setTimeout>
  readonly send: () => unknown
  /** Sends it with nothing before the request itself, as the page is left. */
  readonly last: () => unknown
}

const NONE: readonly ButtonView[] = []
let all: readonly ButtonView[] = NONE
let presses: ReadonlyMap<string, Press> = new Map()
const held = new Map<string, Held>()
const listeners = new Set<() => void>()

const tell = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Reads the person's buttons, such as one a Wicamarade or another device just made. */
export async function readButtons(client: WicaClient): Promise<void> {
  const found = await client.buttons()
  if (!found.ok || JSON.stringify(found.value.buttons) === JSON.stringify(all)) return
  all = found.value.buttons
  tell()
}

export const useButtons = () =>
  useSyncExternalStore(
    subscribe,
    () => all,
    () => NONE,
  )
export const usePresses = () =>
  useSyncExternalStore(
    subscribe,
    () => presses,
    () => presses,
  )

const show = (id: string, now: Press | null) => {
  const next = new Map(presses)
  if (now === null) next.delete(id)
  else next.set(id, now)
  presses = next
  tell()
}

function leave(id: string, how: 'send' | 'last' = 'send') {
  const one = held.get(id)
  if (one === undefined) return
  clearTimeout(one.timer)
  held.delete(id)
  one[how]()
  show(id, 'sent')
  setTimeout(() => {
    if (!held.has(id)) show(id, null)
  }, SENT_MS)
}

/** Has `send` run in a few seconds, or `last` if the page is left, unless the press is taken back. */
export function press(id: string, send: Held['send'], last: Held['last']) {
  if (presses.has(id)) return
  held.set(id, { send, last, timer: setTimeout(() => leave(id), UNDO_MS) })
  show(id, 'undo')
}

export function takeBack(id: string) {
  clearTimeout(held.get(id)?.timer)
  held.delete(id)
  show(id, null)
}

// A page that is left sends what was asked: the person did not take it back.
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => {
    for (const id of held.keys()) leave(id, 'last')
  })
