// A key that a link hands over (ADR 0029): anyone can send such a link and read what is written
// with its key, so the link records no consent, and signing in asks before moving its
// conversations, even once the visitor continued them as a guest. The browser's storage, address
// and history are small stand-ins for the page's own.

import { beforeEach, expect, test } from 'bun:test'
import {
  adoptKey,
  earlierGuestKeys,
  guestConsent,
  guestKey,
  handedKey,
  keysAtSignIn,
} from '../src/guest.ts'

const mine = { id: 'mine', secret: 'mine-secret' }
const sent = { id: 'sent', secret: 'sent-secret' }

function openPage(hash: string) {
  const stored = new Map<string, string>()
  const page = { pathname: '/', search: '', hash }
  Object.assign(globalThis, {
    localStorage: {
      getItem: (name: string) => stored.get(name) ?? null,
      setItem: (name: string, value: string) => void stored.set(name, value),
      removeItem: (name: string) => void stored.delete(name),
    },
    location: page,
    history: {
      state: null,
      replaceState: (_state: unknown, _title: string, url: string) => {
        const at = url.indexOf('#')
        page.hash = at === -1 ? '' : url.slice(at)
      },
    },
  })
  return page
}

beforeEach(() => openPage(''))

test('a link hands a key over without recording any consent, and leaves the address', () => {
  const page = openPage(`#guest=${sent.id}.${sent.secret}&other=1`)
  expect(handedKey()).toEqual(sent)
  expect(page.hash).toBe('#other=1')
  expect(guestConsent()).toBeNull()
  expect(guestKey()).toBeNull()
})

test("a key the visitor adopts from a link moves to their account only once they're asked", () => {
  localStorage.setItem('wica-guest', JSON.stringify(mine))
  expect(adoptKey(sent)).toBe(true)
  expect(guestKey()).toEqual(sent)
  expect(earlierGuestKeys()).toEqual([mine])
  // Their own earlier key moves at once; the one from the link waits for their answer.
  expect(keysAtSignIn(null)).toEqual({ take: [mine], ask: sent })
})

test("the visitor's own key moves at once, and a key still in the address is asked about", () => {
  localStorage.setItem('wica-guest', JSON.stringify(mine))
  expect(keysAtSignIn(null)).toEqual({ take: [mine], ask: null })
  expect(keysAtSignIn(sent)).toEqual({ take: [mine], ask: sent })
})
