// A visitor without an account (ADR 0016, 0029). Their key and their answer to the consent stay in
// this browser's storage. The key exists only once they agree to the fingerprint, and every
// request of theirs carries it with the fingerprint, which counts their messages each day. Signing
// in moves their conversations to the account. The guest chat of another site hands its key over
// in the address (`#guest=`), since this page cannot read that site's storage. Anyone can send
// such a link, and whoever made it can read what is written with its key, so a handed key becomes
// the visitor's only once they agree, never brings their consent with it, and is marked: signing
// in asks before moving its conversations. A visitor who had a key of their own already keeps it
// aside, and signing in moves its conversations too.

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
/** The id of the key the visitor took from a link, whose conversations move only once asked. */
const HANDED = 'wica-guest-handed'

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

export function forgetGuestKey() {
  localStorage.removeItem(KEY)
  localStorage.removeItem(HANDED)
}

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
 * once; `null` when there is none. It is only a proposal: nothing is kept until the visitor agrees.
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
  return { id, secret }
}

/**
 * Makes a handed key the visitor's own, once they agreed, so they find the conversation they came
 * for. A key they had already goes aside; returns whether one did.
 */
export function adoptKey(key: GuestKeyView): boolean {
  const own = guestKey()
  if (own?.id === key.id) return false
  if (own !== null) localStorage.setItem(EARLIER, JSON.stringify([...earlierGuestKeys(), own]))
  localStorage.setItem(KEY, JSON.stringify(key))
  localStorage.setItem(HANDED, JSON.stringify(key.id))
  return own !== null
}

/**
 * What signing in does with this browser's keys: the conversations of `take` move at once, those
 * of `ask` only once the person agrees. A key from a link, handed now or taken earlier as a guest,
 * is asked about, since whoever sent the link holds it too.
 */
export function keysAtSignIn(handed: GuestKeyView | null): {
  readonly take: readonly GuestKeyView[]
  readonly ask: GuestKeyView | null
} {
  const own = guestKey()
  const fromLink = own !== null && read<string>(HANDED) === own.id
  const take = [...(own === null || fromLink ? [] : [own]), ...earlierGuestKeys()]
  if (handed !== null && handed.id !== own?.id) return { take, ask: handed }
  return { take, ask: fromLink ? own : null }
}

/** Whether the pages show to a guest, who may only start, read and continue conversations. */
export const GuestContext = createContext(false)

export const useIsGuest = () => useContext(GuestContext)
