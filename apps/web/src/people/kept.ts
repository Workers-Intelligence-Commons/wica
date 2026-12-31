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

const KEPT_COPY = 'wica:kept-copy'

/** Keeps the link of a copy someone read before they signed in (ADR 0109), by what its address holds. */
export function keepCopy(token: string) {
  try {
    localStorage.setItem(KEPT_COPY, JSON.stringify({ token, at: Date.now() }))
  } catch {
    // Without a storage, they open the link again.
  }
}

/** The link of a copy kept, until `forgetCopy`. */
export function keptCopy(): string | null {
  try {
    const text = localStorage.getItem(KEPT_COPY)
    if (text === null) return null
    const kept = JSON.parse(text) as { readonly token: string; readonly at: number }
    return Date.now() - kept.at < KEPT_MS ? kept.token : null
  } catch {
    return null
  }
}

export function forgetCopy() {
  try {
    localStorage.removeItem(KEPT_COPY)
  } catch {
    // Nothing was kept.
  }
}
