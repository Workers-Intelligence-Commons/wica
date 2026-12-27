// A visitor without an account: a person Wica created without an account yet (ADR 0016, 0040).
// Their key and their answer to the consent stay in this browser's storage. The key exists only
// once they agree to the fingerprint, and every request of theirs carries it with the fingerprint,
// which counts their messages each day. Signing in moves their conversations to the account.

import {
  createWicaClient,
  GUEST_FINGERPRINT_HEADER,
  GUEST_HEADER,
  type GuestKeyView,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { createContext, useContext } from 'react'

const KEY = 'wica-guest'
const CONSENT = 'wica-guest-consent'
/**
 * What a browser kept when a guest chat on another site still handed keys over (ADR 0029, which
 * ADR 0040 replaces): the keys put aside, and the id of a key taken from a link.
 */
const EARLIER = 'wica-guest-earlier'
const HANDED = 'wica-guest-handed'

/** What the visitor accepts before talking to Wica without an account. */
export const GUEST_CONSENT = {
  text:
    'You can talk to Wica without an account. To count your messages each day, Wica makes a code ' +
    'from a fingerprint of your browser and your network address, if you agree.',
  more: [
    'The fingerprint comes from your browser’s screen, language, time zone and graphics. Wica ' +
      'keeps only the code, which cannot be turned back into these details, and uses it for ' +
      'nothing else.',
    'Your conversations stay with this browser until you sign in, then they move to your ' +
      'account. Wica forgets them after 30 days without a message.',
    'When you sign in, Wica counts the tries that come from your network address, so that nobody ' +
      'can guess passwords without end. It keeps a code in place of the address, for a few hours.',
  ],
} as const

/** How often a guest's page reads its conversations, since a guest's key cannot open a socket. */
const GUEST_POLL_MS = 1500

function read<T>(name: string): T | null {
  try {
    const text = localStorage.getItem(name)
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

export const guestKey = (): GuestKeyView | null => read<GuestKeyView>(KEY)

export function forgetGuestKey() {
  localStorage.removeItem(KEY)
  localStorage.removeItem(HANDED)
}

/** The visitor's answer: `true` agreed, `false` declined, `null` not asked yet. */
export const guestConsent = (): boolean | null =>
  read<{ granted: boolean }>(CONSENT)?.granted ?? null

export function answerGuestConsent(granted: boolean) {
  localStorage.setItem(CONSENT, JSON.stringify({ granted, at: new Date().toISOString() }))
}

/**
 * The keys whose conversations move to the person's account when they sign in: their own key, and
 * those an older guest chat put aside. A key that came from a link stays out, since whoever sent
 * the link holds it too; it is forgotten here, and Wica forgets its conversations after 30 days.
 */
export function keysAtSignIn(): readonly GuestKeyView[] {
  const own = guestKey()
  const fromLink = own !== null && read<string>(HANDED) === own.id
  if (fromLink) forgetGuestKey()
  const earlier = read<GuestKeyView[]>(EARLIER) ?? []
  localStorage.removeItem(EARLIER)
  return [...(own === null || fromLink ? [] : [own]), ...earlier]
}

let fingerprint: Promise<string> | null = null

/**
 * A code for this browser: the hash of what it shows of itself, the same on every visit. Compute
 * it only once the visitor agreed; it goes to Wica only, which hashes it again with the address.
 */
function browserFingerprint(): Promise<string> {
  fingerprint ??= (async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 40
    const context = canvas.getContext('2d')
    if (context) {
      context.textBaseline = 'top'
      context.font = '16px serif'
      context.fillStyle = '#c00'
      context.fillRect(10, 5, 60, 20)
      context.fillStyle = '#123'
      context.fillText('Wica, 0123 ☂', 4, 12)
    }
    const traits = [
      navigator.userAgent,
      navigator.language,
      [...navigator.languages].join(','),
      `${screen.width}x${screen.height}x${screen.colorDepth}`,
      String(devicePixelRatio),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      String(navigator.hardwareConcurrency),
      canvas.toDataURL(),
    ].join('|')
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(traits))
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  })()
  return fingerprint
}

/**
 * The client of a guest: each request carries the key and the fingerprint and never a cookie, so
 * an account never answers it, and the streams are read over HTTP.
 */
function guestClient(url: string, key: GuestKeyView, print: string): WicaClient {
  const header = `${key.id}.${key.secret}`
  return createWicaClient({
    url,
    pollMs: GUEST_POLL_MS,
    fetch: (request) => {
      const headers = new Headers(request.headers)
      headers.set(GUEST_HEADER, header)
      headers.set(GUEST_FINGERPRINT_HEADER, print)
      return fetch(new Request(request, { headers, credentials: 'omit' }))
    },
  })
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

/** Whether the pages show to a guest, who may only start, read and continue conversations. */
export const GuestContext = createContext(false)

export const useIsGuest = () => useContext(GuestContext)
