// A stream's socket outlives the request that opened it: once the credential it opened with is
// revoked, Wica closes the reading at once, and asks the client to open a new socket with a fresh
// credential (ADR 0011, 0081). The next check of the rights does it too, should the wake be lost.

import { afterEach, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { ok } from '../src/result.ts'
import { startSinglePersonWica, type WicaExtras } from './fixtures/wica.ts'

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

const until = async (met: () => boolean, tries = 100) => {
  for (let i = 0; i < tries && !met(); i++) await Bun.sleep(10)
  return met()
}

async function reading(extras: WicaExtras = {}) {
  const wica = await startSinglePersonWica(() => reply('Hello'), extras)
  closing.push(async () => {
    await wica.settle()
    await wica.stop()
  })
  const cookie = await wica.launch()
  /** A socket that reads the index of the person with `headers`, once it reads. */
  const read = async (headers: Record<string, string>) => {
    const stream = encodeURIComponent('index:local')
    const address = `${wica.url.replace('http', 'ws')}/api/streams/${stream}/socket`
    const socket = new WebSocket(address, { headers } as never)
    closing.unshift(async () => socket.close())
    const messages: { t: string; reason?: string }[] = []
    socket.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
    await new Promise((resolve) => socket.addEventListener('open', resolve))
    socket.send(JSON.stringify({ t: 'open', attempt: 1, after: null }))
    expect(await until(() => messages.length > 0)).toBe(true)
    const closed = () => messages.find((it) => it.t === 'closed')?.reason
    expect(closed()).toBeUndefined()
    return { socket, closed }
  }
  const send = (method: string, path: string, body?: object) =>
    fetch(`${wica.url}${path}`, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  const key = async () => {
    const created = await send('POST', '/auth/api-keys', { name: 'reader', rights: ['agents'] })
    return (await created.json()) as { key: { id: string }; token: string }
  }
  return { wica, cookie, read, send, key }
}

test('closes at once the reading of a key revoked alone, and leaves the others', async () => {
  const { cookie, read, send, key } = await reading()
  const { key: made, token } = await key()
  const [byKey, byBrowser] = [
    await read({ authorization: `Bearer ${token}` }),
    await read({ cookie }),
  ]
  expect((await send('DELETE', `/auth/api-keys/${made.id}`)).status).toBe(204)
  expect(await until(() => byKey.closed() !== undefined)).toBe(true)
  expect(byKey.closed()).toBe('reauthenticate')
  await Bun.sleep(50)
  expect(byBrowser.closed()).toBeUndefined()
})

test('closes at once the reading of a browser that signs out', async () => {
  const { cookie, read, send } = await reading()
  const byBrowser = await read({ cookie })
  expect((await send('DELETE', '/auth/session')).status).toBe(204)
  expect(await until(() => byBrowser.closed() !== undefined)).toBe(true)
  expect(byBrowser.closed()).toBe('reauthenticate')
})

test('closes it at the next check when nothing said that the key was revoked', async () => {
  const { wica, read, key } = await reading({ rightsRecheckMs: 0 })
  const { key: made, token } = await key()
  const byKey = await read({ authorization: `Bearer ${token}` })
  // As another server that stopped before it could say so.
  const { find } = wica.ports.auth.apiKeys
  Object.assign(wica.ports.auth.apiKeys, {
    find: async (hash: string, now: Date) => {
      const found = await find(hash, now)
      return found.ok && found.value?.id === made.id ? ok(null) : found
    },
  })
  await Bun.sleep(50)
  expect(byKey.closed()).toBeUndefined()
  byKey.socket.send(JSON.stringify({ t: 'ping' }))
  expect(await until(() => byKey.closed() !== undefined)).toBe(true)
  expect(byKey.closed()).toBe('reauthenticate')
})
