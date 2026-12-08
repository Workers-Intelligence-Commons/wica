// A stream's socket outlives the request that opened it: once the credential it opened with is
// revoked, Wica closes the reading at its next check of the rights, and asks the client to
// open a new socket with a fresh credential (ADR 0011).

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

let wica: RunningWica
let cookie: string

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Hello'), { rightsRecheckMs: 0 })
  cookie = await wica.launch()
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

test('closes the reading of a socket whose API key was revoked', async () => {
  const created = await fetch(`${wica.url}/auth/api-keys`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'reader', rights: ['agents'] }),
  })
  const { key, token } = (await created.json()) as { key: { id: string }; token: string }
  const stream = encodeURIComponent('index:local')
  const socket = new WebSocket(`${wica.url.replace('http', 'ws')}/api/streams/${stream}/socket`, {
    headers: { authorization: `Bearer ${token}` },
  } as never)
  const messages: { t: string; reason?: string }[] = []
  socket.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve) => socket.addEventListener('open', resolve))
  socket.send(JSON.stringify({ t: 'open', attempt: 1, after: null }))
  for (let i = 0; i < 100 && messages.length === 0; i++) await Bun.sleep(10)
  expect(messages.some((m) => m.t === 'closed')).toBe(false)

  const revoked = await fetch(`${wica.url}/auth/api-keys/${key.id}`, {
    method: 'DELETE',
    headers: { cookie },
  })
  expect(revoked.status).toBe(204)
  socket.send(JSON.stringify({ t: 'ping' }))
  for (let i = 0; i < 100 && !messages.some((m) => m.t === 'closed'); i++) await Bun.sleep(10)
  expect(messages.find((m) => m.t === 'closed')).toMatchObject({ reason: 'reauthenticate' })
  socket.close()
})
