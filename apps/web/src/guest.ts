// A visitor without an account (ADR 0016, 0029). Their key and their answer to the consent stay in
// this browser's storage. The key exists only once they agree to the fingerprint, and every
// request of theirs carries it with the fingerprint, which counts their messages each day. Signing
// in moves their conversations to the account. The guest chat of another site hands its key over
// in the address (`#guest=`), since this page cannot read that site's storage. A visitor who had
// a key of their own already keeps it aside, and signing in moves its conversations too.

import {
  createWicaClient,
  type GuestKeyView,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { browserFingerprint, guestClient } from '@workers-intelligence-commons/wica-guest-chat'
import { createContext, useContext } from 'react'

const KEY = 'wica-guest'
const EARLIER = 'wica-guest-earlier'
const CONSENT = 'wica-guest-consent'

function read<T>(name: string): T | null {
  try {
    const text = localStorage.getItem(name)
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

export const guestKey = (): GuestKeyView | null => read<GuestKeyView>(KEY)

/** The keys this browser held before a guest chat handed over another one. */
export const earlierGuestKeys = (): GuestKeyView[] => read<GuestKeyView[]>(EARLIER) ?? []

export const forgetGuestKey = () => localStorage.removeItem(KEY)

/** Forgets one of the earlier keys, once its conversations moved. */
export function forgetEarlierKey(key: GuestKeyView) {
  const left = earlierGuestKeys().filter((k) => k.id !== key.id)
  if (left.length === 0) localStorage.removeItem(EARLIER)
  else localStorage.setItem(EARLIER, JSON.stringify(left))
}

/** The visitor's answer: `true` agreed, `false` declined, `null` not asked yet. */
export const guestConsent = (): boolean | null =>
  read<{ granted: boolean }>(CONSENT)?.granted ?? null

export function answerGuestConsent(granted: boolean) {
  localStorage.setItem(CONSENT, JSON.stringify({ granted, at: new Date().toISOString() }))
}

/**
 * The client of a guest. `null` until the visitor agreed, or when Wica made no key; a key is made
 * on the first visit and kept in this browser.
 */
export async function startGuest(url: string): Promise<WicaClient | null> {
  if (guestConsent() !== true) return null
  const print = await browserFingerprint()
  let key = guestKey()
  if (key === null) {
    const made = await createWicaClient({ url }).createGuest()
    if (!made.ok) return null
    key = made.value
    localStorage.setItem(KEY, JSON.stringify(key))
  }
  return guestClient(url, key, print)
}

/**
 * The key the guest chat of another site handed over in the address, removed from the address at
 * once; `null` when there is none. The consent given there comes with it.
 */
export function handedKey(): GuestKeyView | null {
  const params = new URLSearchParams(location.hash.slice(1))
  const handed = params.get('guest')
  if (handed === null) return null
  params.delete('guest')
  const rest = params.toString()
  history.replaceState(
    history.state,
    '',
    `${location.pathname}${location.search}${rest ? `#${rest}` : ''}`,
  )
  const [id, secret] = handed.split('.')
  if (!id || !secret) return null
  answerGuestConsent(true)
  return { id, secret }
}

/**
 * Makes a handed key the visitor's own, so they find the conversation they came for. A key they
 * had already goes aside; returns whether one did.
 */
export function adoptKey(key: GuestKeyView): boolean {
  const own = guestKey()
  if (own?.id === key.id) return false
  if (own !== null) localStorage.setItem(EARLIER, JSON.stringify([...earlierGuestKeys(), own]))
  localStorage.setItem(KEY, JSON.stringify(key))
  return own !== null
}

/** Whether the pages show to a guest, who may only start, read and continue conversations. */
export const GuestContext = createContext(false)

export const useIsGuest = () => useContext(GuestContext)
