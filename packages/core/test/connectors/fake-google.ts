// A server whose settings hold the client of Google's suite, with Google's authorization server as a
// fake that only Wica's `fetch` reaches: it checks the client, PKCE and the refresh tokens, and
// answers one token per code.

import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { pkceChallenge } from '../../src/auth/tokens.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { savedSettings } from '../fixtures/settings.ts'
import type { ClientsSetting } from '../../src/settings/port.ts'
import { databases } from '../storage.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(5)))
export const TOKEN_URL = 'https://oauth2.googleapis.com/token'

/** Google's token endpoint, for the client `client-1` whose secret is `s3cret`. */
export function fakeGoogle() {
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

/** The setting of a server that holds the client of Google's suite: `client-1`, secret `s3cret`. */
export const GOOGLE_CLIENT: ClientsSetting = {
  google: { clientId: 'client-1', clientSecret: 's3cret' },
}

export async function setUp(clients: ClientsSetting = GOOGLE_CLIENT) {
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
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: scriptedModel(() => reply('Ok.')) },
    quotas: { kind: 'none' },
    secrets,
    connectors: { fetch: google.fetch },
    settings: await savedSettings(ports.settings, secrets, { clients }),
    newId: () => `id-${++ids}`,
  })
  const person = async (personId: string) => {
    await ports.auth.people.create({ id: personId, name: personId, at: new Date() })
    const session = await signedIn(ports.auth, personId)
    return async (method: string, path: string, body?: unknown) => {
      const response = await wica.app.request(path, {
        method,
        headers: { ...session, 'content-type': 'application/json' },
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
