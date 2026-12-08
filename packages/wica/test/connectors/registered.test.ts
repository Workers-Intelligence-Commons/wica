// The services that accept only a client registered with them (ADR 0024): they wait until an
// administrator of this Wica gives the client, then a person signs in through it with the
// authorization code and PKCE, and the tokens refresh through it. Google's authorization server
// is a fake reached only through Wica's `fetch`.

import { expect, test } from 'bun:test'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { hashToken, pkceChallenge } from '../../src/auth/tokens.ts'
import { catalogEntry, signsInRegistered } from '../../src/connectors/catalog.ts'
import { registeredRefresh } from '../../src/connectors/registered.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { RefreshRefused } from '../../src/secrets/port.ts'
import { databases } from '../storage.ts'

const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(5)))
const TOKEN_URL = 'https://oauth2.googleapis.com/token'

/** Google's token endpoint, for the client `client-1` whose secret is `s3cret`. */
function fakeGoogle() {
  const codes = new Map<string, { challenge: string; redirect: string }>()
  const seen: URLSearchParams[] = []
  const fetch: typeof globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.url !== TOKEN_URL) return new Response('not found', { status: 404 })
    const form = new URLSearchParams(await request.text())
    seen.push(form)
    if (form.get('client_id') !== 'client-1' || form.get('client_secret') !== 's3cret')
      return Response.json({ error: 'invalid_client' }, { status: 401 })
    if (form.get('grant_type') === 'refresh_token')
      return form.get('refresh_token') === 'rt-1'
        ? Response.json({ access_token: 'at-2', expires_in: 3600 })
        : Response.json({ error: 'invalid_grant' }, { status: 400 })
    const grant = codes.get(form.get('code') ?? '')
    if (
      grant === undefined ||
      grant.redirect !== form.get('redirect_uri') ||
      (await pkceChallenge(form.get('code_verifier') ?? '')) !== grant.challenge
    )
      return Response.json({ error: 'invalid_grant' }, { status: 400 })
    return Response.json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600 })
  }) as typeof globalThis.fetch
  /** Where Google sends the person back once they signed in at `authorize`. */
  const approve = (authorize: string) => {
    const url = new URL(authorize)
    const code = crypto.randomUUID()
    codes.set(code, {
      challenge: url.searchParams.get('code_challenge') ?? '',
      redirect: url.searchParams.get('redirect_uri') ?? '',
    })
    const back = new URL(url.searchParams.get('redirect_uri') ?? '')
    back.searchParams.set('code', code)
    back.searchParams.set('state', url.searchParams.get('state') ?? '')
    return `${back.pathname}${back.search}`
  }
  return { fetch, approve, seen }
}

async function setUp() {
  const { db, close } = await databases.sqlite()
  const google = fakeGoogle()
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now: () => new Date(),
    fetch: google.fetch,
  })
  let ids = 0
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', methods: [] } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: scriptedModel(() => reply('Ok.')) },
    quotas: { kind: 'none' },
    secrets,
    connectors: { fetch: google.fetch },
    newId: () => `id-${++ids}`,
  })
  const person = async (personId: string) => {
    await ports.auth.people.create({ id: personId, name: personId, at: new Date() })
    const token = `wica_key_${personId}`
    await ports.auth.apiKeys.create({
      id: `key-${personId}`,
      name: 'tests',
      rights: ['wica'],
      createdAt: new Date(),
      personId,
      tokenHash: await hashToken(token),
    })
    return async (method: string, path: string, body?: unknown) => {
      const response = await wica.app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return {
        status: response.status,
        location: response.headers.get('location'),
        body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>),
      }
    }
  }
  return { wica, ports, secrets, google, person, close }
}

test('Google Drive waits for its client, then signs in through it with PKCE', async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  const olga = await t.person('olga')
  await t.ports.orgs.setInstanceAdmin('olga', true)
  const available = async () => {
    const catalog = await ada('GET', '/api/connectors/catalog')
    const entries = catalog.body?.['entries'] as { id: string; available: boolean }[]
    return entries.find((entry) => entry.id === 'google-drive')?.available
  }
  expect(await available()).toBe(false)

  // Only an administrator of this Wica gives the client, and its secret never comes back.
  const given = { clientId: 'client-1', clientSecret: 's3cret' }
  expect((await ada('PUT', '/api/connectors/clients/google-drive', given)).status).toBe(403)
  expect((await ada('GET', '/api/connectors/clients')).status).toBe(403)
  expect((await olga('PUT', '/api/connectors/clients/notion', given)).status).toBe(404)
  expect((await olga('PUT', '/api/connectors/clients/google-drive', given)).status).toBe(204)
  const clients = await olga('GET', '/api/connectors/clients')
  expect(clients.body?.['clients']).toContainEqual({
    service: 'google-drive',
    name: 'Google Drive',
    configured: true,
    redirectUrl: 'http://localhost/api/connectors/callback',
    registration: 'https://developers.google.com/workspace/guides/configure-mcp-servers',
  })
  expect(JSON.stringify(clients.body)).not.toContain('s3cret')
  expect(await available()).toBe(true)

  const drive = await ada('POST', '/api/connectors', { catalogId: 'google-drive' })
  expect(drive.status).toBe(201)
  const id = drive.body?.['id'] as string
  const accountId = ((drive.body?.['accounts'] ?? []) as { id: string }[])[0]?.id
  const started = await ada('POST', `/api/connectors/${id}/accounts/${accountId}/sign-in`)
  const authorize = new URL(started.body?.['url'] as string)
  expect(authorize.origin + authorize.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
  expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
    client_id: 'client-1',
    response_type: 'code',
    code_challenge_method: 'S256',
    access_type: 'offline',
    scope:
      'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file',
  })
  const back = await ada('GET', t.google.approve(authorize.href))
  expect(back.location).toBe(`/settings/connectors?connected=${id}`)
  const connectors = await ada('GET', '/api/connectors')
  const listed = (connectors.body?.['connectors'] ?? []) as { accounts: object[] }[]
  const account = listed[0]?.accounts[0]
  expect(account).toMatchObject({ auth: 'oauth', status: 'ready' })
  expect(t.google.seen.at(-1)?.get('client_secret')).toBe('s3cret')

  // Without its client, the service waits again, and no sign-in starts.
  expect((await olga('DELETE', '/api/connectors/clients/google-drive')).status).toBe(204)
  expect(await available()).toBe(false)
  const again = await ada('POST', `/api/connectors/${id}/accounts/${accountId}/sign-in`)
  expect([again.status, again.body?.['error']]).toEqual([404, 'NotOffered'])
  await t.wica.close()
  await t.close()
})

test('the tokens refresh through the client registered now, and stop once it is gone', async () => {
  const t = await setUp()
  const entry = catalogEntry('gmail')
  if (!signsInRegistered(entry)) throw new Error('Gmail signs in through a registered client')
  const refresh = registeredRefresh(entry, t.secrets, t.google.fetch, () => new Date())
  const current = {
    kind: 'oauth',
    accessToken: 'at-1',
    refreshToken: 'rt-1',
    expiresAt: null,
  } as const
  await expect(refresh(current)).rejects.toBeInstanceOf(RefreshRefused)
  const ada = await t.person('ada')
  await t.ports.orgs.setInstanceAdmin('ada', true)
  await ada('PUT', '/api/connectors/clients/gmail', {
    clientId: 'client-1',
    clientSecret: 's3cret',
  })
  expect(await refresh(current)).toMatchObject({ accessToken: 'at-2', refreshToken: 'rt-1' })
  await expect(refresh({ ...current, refreshToken: 'old' })).rejects.toBeInstanceOf(RefreshRefused)
  await t.wica.close()
  await t.close()
})
