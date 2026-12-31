// A page whose live connection Wica refuses (ADR 0011): it stops asking, says so, and asks again when
// someone or something tells it that the answer may have changed.

import { expect, test } from 'bun:test'
import { createWicaClient } from '../src/client.ts'
import type { Timers } from '../src/sync/follower.ts'

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

/** The stream the address of a socket names. */
const streamIn = (url: string) => decodeURIComponent(url.split('/').at(-2) ?? '')

/** Wica as a page meets it: what it answers the address of a socket, and the sockets it opens. */
function page(answers: (stream: string) => number | 'opens') {
  let now = 0
  let waiting: { readonly at: number; readonly run: () => void }[] = []
  const timers: Timers = {
    now: () => now,
    setTimeout(run, ms) {
      const timer = { at: now + ms, run }
      waiting.push(timer)
      return () => void (waiting = waiting.filter((it) => it !== timer))
    },
  }
  const asked: string[] = []
  const open = new Map<string, EventTarget>()
  const client = createWicaClient({
    url: 'http://wica.test',
    timers,
    random: () => 0.5,
    fetch: async (request) => {
      const answer = request.url.endsWith('/socket') ? answers(streamIn(request.url)) : 200
      return Response.json({}, { status: answer === 'opens' ? 404 : answer })
    },
    webSocket: (url) => {
      const stream = streamIn(url)
      asked.push(stream)
      const socket = Object.assign(new EventTarget(), {
        readyState: 1,
        send: () => undefined,
        close: () => undefined,
      })
      const opens = answers(stream) === 'opens'
      if (opens) open.set(stream, socket)
      queueMicrotask(() => socket.dispatchEvent(new Event(opens ? 'open' : 'close')))
      return socket as unknown as WebSocket
    },
  })
  return {
    client,
    times: (stream: string) => asked.filter((it) => it === stream).length,
    says: (stream: string, message: object) =>
      open
        .get(stream)
        ?.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) })),
    async pass(ms: number) {
      const until = now + ms
      for (;;) {
        await settle()
        const next = waiting.filter((it) => it.at <= until).toSorted((a, b) => a.at - b.at)[0]
        if (!next) break
        now = next.at
        waiting = waiting.filter((it) => it !== next)
        next.run()
      }
      now = until
    },
  }
}
const HOUR = 3_600_000

test('a page whose sockets are refused stops asking, says so, and asks again on demand', async () => {
  let refuses = true
  const wica = page(() => (refuses ? 404 : 'opens'))
  const told: string[] = []
  wica.client.connection.subscribe(() => told.push(wica.client.connection.status()))
  wica.client.stream('one').listen(() => undefined)
  await wica.pass(HOUR)
  expect(wica.times('one')).toBeLessThan(8)
  expect(told).toEqual(['refused'])
  const before = wica.times('one')
  // An answer to a request says nothing of the sockets.
  await wica.client.requests()
  await wica.pass(HOUR)
  expect([wica.times('one'), wica.client.connection.status()]).toEqual([before, 'refused'])
  refuses = false
  wica.client.connection.check()
  await wica.pass(1_000)
  expect(wica.times('one')).toBe(before + 1)
  expect(wica.client.connection.status()).toBe('ok')
})

test('a stream the person may not read is asked for again only once something changed', async () => {
  let mayRead = false
  const wica = page((stream) => (stream === 'open' || mayRead ? 'opens' : 403))
  wica.client.stream('open').listen(() => undefined)
  const seat = wica.client.stream('seat')
  seat.listen(() => undefined)
  await wica.pass(HOUR)
  expect([wica.times('seat'), seat.status()]).toEqual([1, 'forbidden'])
  expect(wica.client.connection.status()).toBe('ok')
  mayRead = true
  wica.says('open', { t: 'changes', attempt: 1, changes: [] })
  await wica.pass(5_000)
  expect(wica.times('seat')).toBe(2)
})

test('a socket that fails while Wica fails too is asked for again', async () => {
  let answer: number | 'opens' = 503
  const wica = page(() => answer)
  wica.client.stream('one').listen(() => undefined)
  await wica.pass(5 * 60_000)
  expect(wica.client.connection.status()).toBe('ok')
  const before = wica.times('one')
  expect(before).toBeGreaterThan(8)
  answer = 'opens'
  await wica.pass(40_000)
  expect(wica.times('one')).toBeGreaterThan(before)
})
