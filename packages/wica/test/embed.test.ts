// The guest chat other sites hold (ADR 0029): the sites of WICA_EMBED_ORIGINS reach the guest
// routes from their pages, always as guests and under the guests' daily count, and no other site
// gets an answer its page can read.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { embedOriginsSetting } from '../src/platform/settings.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

const SITE = 'https://site.example'

let wica: RunningWica
let cookie: string

const from = (origin: string | null, path: string, init: RequestInit = {}) =>
  fetch(`${wica.url}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(origin === null ? {} : { origin }),
      ...init.headers,
    },
  })

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Hello.'), {
    guestDailyMessages: 1,
    embedOrigins: [SITE],
  })
  cookie = await wica.launch()
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

describe('a site of WICA_EMBED_ORIGINS', () => {
  test('learns what a guest may do, and asks before it sends a guest key', async () => {
    const info = await from(SITE, '/auth/embed')
    expect(info.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(await info.json()).toEqual({ dailyMessages: 1 })
    const preflight = await from(SITE, '/api/conversations', {
      method: 'OPTIONS',
      headers: { 'access-control-request-method': 'POST' },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(preflight.headers.get('access-control-allow-headers')).toContain('x-wica-guest')
    expect(preflight.headers.get('access-control-allow-credentials')).toBeNull()
  })

  test('holds a guest chat under the daily count of guests', async () => {
    const taken = await from(SITE, '/auth/guests', { method: 'POST' })
    expect(taken.status).toBe(201)
    expect(taken.headers.get('access-control-allow-origin')).toBe(SITE)
    const { id, secret } = (await taken.json()) as { id: string; secret: string }
    const guest = { 'x-wica-guest': `${id}.${secret}` }
    const started = await from(SITE, '/api/conversations', {
      method: 'POST',
      headers: guest,
      body: JSON.stringify({ title: 'Hi' }),
    })
    expect(started.status).toBe(201)
    const { id: conversation } = (await started.json()) as { id: string }
    const send = () =>
      from(SITE, `/api/conversations/${conversation}/messages`, {
        method: 'POST',
        headers: guest,
        body: JSON.stringify({ parts: [{ type: 'text', text: 'Hello' }] }),
      })
    expect((await send()).status).toBe(204)
    const second = await send()
    expect(second.status).toBe(429)
    expect(second.headers.get('access-control-allow-origin')).toBe(SITE)
    await wica.settle()
  })

  test("acts as nobody with a person's cookie or key, so an account never answers it", async () => {
    const own = await from(null, '/api/conversations', { headers: { cookie } })
    expect(own.status).toBe(200)
    const withCookie = await from(SITE, '/api/conversations', { headers: { cookie } })
    expect(withCookie.status).toBe(401)
    const session = await from(SITE, '/auth/guests', { method: 'POST', headers: { cookie } })
    expect(session.headers.get('set-cookie')).toBeNull()
  })

  test('reaches no route besides those of the guest chat', async () => {
    const agents = await from(SITE, '/api/agents', { headers: { cookie } })
    expect(agents.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('any other site', () => {
  test('gets no header that lets its page read an answer', async () => {
    const other = await from('https://other.example', '/auth/guests', { method: 'POST' })
    expect(other.headers.get('access-control-allow-origin')).toBeNull()
    const preflight = await from('https://other.example', '/api/conversations', {
      method: 'OPTIONS',
    })
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull()
  })
})

test('WICA_EMBED_ORIGINS takes origins only, separated by commas', () => {
  expect(embedOriginsSetting({})).toEqual([])
  expect(
    embedOriginsSetting({ WICA_EMBED_ORIGINS: 'https://a.example, http://localhost:8000' }),
  ).toEqual(['https://a.example', 'http://localhost:8000'])
  expect(() => embedOriginsSetting({ WICA_EMBED_ORIGINS: 'https://a.example/' })).toThrow(
    /WICA_EMBED_ORIGINS/,
  )
  expect(() => embedOriginsSetting({ WICA_EMBED_ORIGINS: 'a.example' })).toThrow(
    /WICA_EMBED_ORIGINS/,
  )
})
