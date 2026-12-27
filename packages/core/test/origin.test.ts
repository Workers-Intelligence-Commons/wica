// A page of another origin cannot act with the person's cookie: neither an unsafe request nor a
// WebSocket. Programs, which send no Origin, keep their cookie's rights.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

let wica: RunningWica
let cookie: string

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Hello'))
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
    // A form or a simple fetch from another page sends text/plain, which needs no preflight.
    headers: { 'content-type': 'text/plain', cookie, ...headers },
    body: JSON.stringify({ name: `Helper ${++made}` }),
  })

describe('a request with the session cookie', () => {
  test('is refused when another origin sends it', async () => {
    const refused = await create({ origin: 'http://127.0.0.1:1', 'sec-fetch-site': 'same-site' })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({ error: 'ForeignOrigin' })
    expect((await create({ origin: 'https://evil.example' })).status).toBe(403)
  })

  test("is served from Wica's own origin and from a program", async () => {
    expect((await create({ origin: wica.url, 'sec-fetch-site': 'same-origin' })).status).toBe(201)
    expect((await create({})).status).toBe(201)
  })

  test('opens no WebSocket for a page of another origin', async () => {
    const open = (origin: string) =>
      fetch(`${wica.url}/api/streams/${encodeURIComponent('index:local')}/socket`, {
        headers: {
          cookie,
          origin,
          upgrade: 'websocket',
          connection: 'Upgrade',
          'sec-websocket-version': '13',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        },
      })
    expect((await open('http://127.0.0.1:1')).status).toBe(403)
    expect((await open(wica.url)).status).toBe(101)
  })
})

/** A post another site's page makes with the person's cookie. */
const foreignPost = (path: string) =>
  fetch(`${wica.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', cookie, origin: 'https://evil.example' },
    body: '{}',
  })

describe("a sign-in method's routes", () => {
  test("take an identity provider's answer from its own site, and nothing else", async () => {
    expect((await foreignPost('/auth/methods/ldap/start')).status).toBe(403)
    expect((await foreignPost('/auth/methods/apple/callback')).status).not.toBe(403)
    expect((await foreignPost('/auth/methods/saml/acs')).status).not.toBe(403)
  })
})

describe('a malformed credential', () => {
  test('is a missing one, not a failure of Wica', async () => {
    const session = await fetch(`${wica.url}/auth/session`, {
      headers: { cookie: 'wica_session=%E0%A4%A' },
    })
    expect(session.status).toBe(401)
    const token = await fetch(`${wica.url}/oauth/token`, {
      method: 'POST',
      headers: { authorization: 'Basic %%%not-base64' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: 'x' }),
    })
    expect(token.status).toBe(401)
    expect(((await token.json()) as { error: string }).error).toBe('invalid_client')
  })
})
