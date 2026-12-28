// The room a guest was in as they signed in or made an account (ADR 0087): the page that opens next,
// after an email or the page of an SSO, leads back to it. It stays in this browser alone.

import type { Route } from '../navigation.ts'

const KEPT = 'wica:kept-room'
/** An email read the next day still leads back. */
const KEPT_MS = 24 * 60 * 60 * 1000

export type KeptRoom = {
  readonly to: Route
  readonly name: string
  /** The guest asked for an account, rather than for the one they had. */
  readonly isNew: boolean
}

export function keepRoom(room: KeptRoom) {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ ...room, at: Date.now() }))
  } catch {
    // Without a storage, the room is in the list all the same.
  }
}

/** The room kept, until `forgetRoom`. */
export function keptRoom(): KeptRoom | null {
  try {
    const text = localStorage.getItem(KEPT)
    if (text === null) return null
    const kept = JSON.parse(text) as KeptRoom & { readonly at: number }
    return Date.now() - kept.at < KEPT_MS ? kept : null
  } catch {
    return null
  }
}

export function forgetRoom() {
  try {
    localStorage.removeItem(KEPT)
  } catch {
    // Nothing was kept.
  }
}
