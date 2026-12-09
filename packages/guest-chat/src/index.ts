// What a guest's chat needs wherever it runs, on Wica's own pages or on another site (ADR 0016,
// 0029): the consent a visitor gives first, the fingerprint of their browser, and a client that
// acts with their guest key.

import {
  createWicaClient,
  GUEST_FINGERPRINT_HEADER,
  GUEST_HEADER,
  type GuestKeyView,
  type Item,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-guest-chat'

/** What the visitor accepts before talking to Wica without an account. */
export const GUEST_CONSENT = {
  title: 'Counting your messages',
  text:
    'To let you try Wica without an account, this page computes a fingerprint of your browser ' +
    '(its screen, language, time zone and graphics), and Wica adds your network address, to count ' +
    'your messages each day. Wica keeps only a code that cannot be turned back into these ' +
    'details, and uses it for nothing else.',
} as const

/** How often a guest's page reads its conversations, since a guest's key cannot open a socket. */
export const GUEST_POLL_MS = 1500

let fingerprint: Promise<string> | null = null

/**
 * A code for this browser: the hash of what it shows of itself, the same on every visit. Compute
 * it only once the visitor agreed; it goes to Wica only, which hashes it again with the address.
 */
export function browserFingerprint(): Promise<string> {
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
export function guestClient(url: string, key: GuestKeyView, print: string): WicaClient {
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

/** What a small chat shows of a conversation: who said what, in order. */
export type ChatLine = {
  readonly key: string
  readonly from: 'you' | 'wica' | 'failure'
  readonly text: string
}

const textOf = (parts: readonly { readonly type: string; readonly text?: string }[]) =>
  parts
    .flatMap((p) => (p.type === 'text' && p.text ? [p.text] : []))
    .join('\n')
    .trim()

/** The lines of a small chat, from a conversation's items in journal order. */
export function chatLines(items: readonly Item[]): ChatLine[] {
  return items.flatMap((item): ChatLine[] => {
    switch (item.kind) {
      case 'message':
        return [{ key: item.id, from: 'you', text: textOf(item.parts) }]
      case 'text':
        return item.text.trim() === '' ? [] : [{ key: item.id, from: 'wica', text: item.text }]
      case 'model_failed':
        return [{ key: item.id, from: 'failure', text: item.error }]
      default:
        return []
    }
  })
}

/** Whether Wica still writes after these items: the last one is the visitor's message. */
export const writing = (items: readonly Item[]): boolean => items.at(-1)?.kind === 'message'

/**
 * The address on Wica where the visitor goes on with their conversation, or starts one, holding
 * their key, which the page takes from the address (ADR 0029).
 */
export function continueAddress(
  wica: string,
  key: GuestKeyView,
  conversationId: string | undefined,
): string {
  const path = conversationId === undefined ? '/' : `/c/${encodeURIComponent(conversationId)}`
  return `${new URL(path, wica).href}#guest=${key.id}.${key.secret}`
}
