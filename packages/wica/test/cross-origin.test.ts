// The interface may live at another origin than the server, as on the official instance, where
// wica.app serves the interface under /space and api.wica.app the server (ADR 0042). Its pages then
// act with the person's cookie, and the server tells the browser so with CORS answers that allow
// credentials; no other origin reads an answer or sends that cookie.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

const INTERFACE = 'https://wica.app/space'
const ORIGIN = 'https://wica.app'

let wica: RunningWica
let cookie: string

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Hello'), { interfaceAddress: INTERFACE })
  cookie = await wica.launch()
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

let made = 0
// Each agent takes its own name, which another agent of the person may not have (ADR 0034).
const create = (headers: Record<string, string>) =>
  fetch(`${wica.url}/api/agents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie, ...headers },
    body: JSON.stringify({ name: `Helper ${++made}` }),
  })

const preflight = (origin: string) =>
  fetch(`${wica.url}/api/agents`, {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  })

describe('a page of the interface', () => {
  test('asks whether it may send the person’s cookie, and the browser is told it may', async () => {
    const answered = await preflight(ORIGIN)
    expect(answered.status).toBe(204)
    expect(answered.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(answered.headers.get('access-control-allow-credentials')).toBe('true')
    expect(answered.headers.get('access-control-allow-methods')).toContain('POST')
    expect(answered.headers.get('access-control-allow-headers')).toContain('content-type')
    expect(answered.headers.get('access-control-max-age')).toBe('600')
    expect(answered.headers.get('vary')).toContain('Origin')
  })

  test('writes with the cookie, and reads an answer the browser hands it', async () => {
    const created = await create({ origin: ORIGIN, 'sec-fetch-site': 'same-site' })
    expect(created.status).toBe(201)
    expect(created.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(created.headers.get('access-control-allow-credentials')).toBe('true')
  })
})

describe('a page of another origin', () => {
  test('is told nothing, and its preflight opens nothing', async () => {
    const answered = await preflight('https://evil.example')
    expect(answered.status).toBe(204)
    expect(answered.headers.get('access-control-allow-origin')).toBeNull()
    expect(answered.headers.get('access-control-allow-credentials')).toBeNull()
  })

  test('is refused the write it makes with the cookie', async () => {
    const refused = await create({ origin: 'https://evil.example' })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({ error: 'ForeignOrigin' })
    expect(refused.headers.get('access-control-allow-origin')).toBeNull()
  })
})

test("Wica's own origin needs no cross-origin answer, and gets none", async () => {
  const created = await create({ origin: wica.url, 'sec-fetch-site': 'same-origin' })
  expect(created.status).toBe(201)
  expect(created.headers.get('access-control-allow-origin')).toBeNull()
})
