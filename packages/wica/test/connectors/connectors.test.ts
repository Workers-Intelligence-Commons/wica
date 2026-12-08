// Connectors through the whole server (ADR 0017, 0013, 0004, 0020): a person adds a remote MCP server
// through the API, signs it in with OAuth, and their agents call its tools with a token they never
// see; the server's notifications wake the agent, and its questions wait for the person's answer.
// The server and its authorization server are a fake reached only through Wica's `fetch`.

import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { callTool, reply, type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { upgradeWebSocket } from 'hono/bun'
import { hashToken } from '../../src/auth/tokens.ts'
import { CONNECTOR_TOOL_META } from '../../src/connectors/tools.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { databases } from '../storage.ts'
import { type FakeServerOptions, fakeConnectorServer, MCP_URL } from './fake-server.ts'

const now = () => new Date()
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))

async function setUp(script: Script, serverOptions: FakeServerOptions = { auth: 'oauth' }) {
  const { db, close } = await databases.sqlite()
  const server = fakeConnectorServer(serverOptions)
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now,
    fetch: server.fetch,
  })
  const pending = new Set<Promise<unknown>>()
  const model = scriptedModel(script)
  let ids = 0
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', methods: [] } },
    now,
    defaultModel: { id: 'scripted', port: model },
    quotas: { kind: 'none' },
    secrets,
    connectors: { fetch: server.fetch },
    newId: () => `id-${++ids}`,
    background: (work) => {
      const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })

  /** A person with an API key that holds every right; returns how they call the API. */
  async function person(personId: string) {
    const at = new Date()
    await ports.auth.people.create({ id: personId, name: personId, at })
    const token = `wica_key_${personId}`
    await ports.auth.apiKeys.create({
      id: `key-${personId}`,
      name: 'tests',
      rights: ['wica'],
      createdAt: at,
      personId,
      tokenHash: await hashToken(token),
    })
    // Calls to Connector tools pass without asking, so the tests follow the calls themselves.
    await wica.agents.setPermissionRules(personId, [
      { name: 'connectors', meta: CONNECTOR_TOOL_META, answer: 'allow' },
    ])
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

  return {
    wica,
    server,
    model,
    ports,
    db,
    person,
    async settle() {
      while (pending.size > 0) await Promise.all(pending)
    },
    close,
  }
}

type Api = Awaited<ReturnType<Awaited<ReturnType<typeof setUp>>['person']>>

/** Adds a Connector and signs it in, as the person does from the settings. */
async function connect(api: Api, server: ReturnType<typeof fakeConnectorServer>, body: object) {
  const added = await api('POST', '/api/connectors', { name: 'notes', url: MCP_URL, ...body })
  expect(added.status).toBe(201)
  const id = added.body?.['id'] as string
  const started = await api('POST', `/api/connectors/${id}/sign-in`)
  expect(started.status).toBe(200)
  const back = new URL(await server.approve(started.body?.['url'] as string))
  const finished = await api('GET', `${back.pathname}${back.search}`)
  expect([finished.status, finished.location]).toEqual([
    303,
    `/settings/connectors?connected=${id}`,
  ])
  return id
}

/** A model that calls `notes__search` after each message of the person, and answers otherwise. */
const searching =
  (query: string): Script =>
  (request) =>
    request.view.at(-1)?.kind === 'message'
      ? callTool(`c${request.view.length}`, 'notes__search', { query })
      : reply('Done.')

const toolNames = (request: ModelRequest | undefined) => request?.tools.map((t) => t.name) ?? []
const said = (request: ModelRequest | undefined) => JSON.stringify(request?.view ?? [])

test('a person signs a Connector in, and their agent calls its tools with a token it never sees', async () => {
  const t = await setUp((request, n) =>
    n === 0 ? callTool('c1', 'notes__search', { query: 'tax' }) : reply('Found it.'),
  )
  const ada = await t.person('ada')
  const id = await connect(ada, t.server, {})

  const listed = await ada('GET', '/api/connectors')
  expect(listed.body?.['connectors']).toEqual([
    expect.objectContaining({ id, name: 'notes', auth: 'oauth', status: 'ready', manage: true }),
  ])
  // The token is in the secrets, encrypted: the database holds no token in clear.
  const rows = JSON.stringify(t.db.all(sql`select * from secrets`))
  expect(rows).not.toContain('access-1')
  expect(rows).not.toContain('refresh-1')

  const agent = await t.wica.agents.create('ada', { name: 'Notes' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Find my tax note.' }])
  await t.settle()
  expect(toolNames(t.model.requests[0])).toContain('notes__search')
  expect(said(t.model.requests[1])).toContain('found tax')
  expect(JSON.stringify(t.model.requests)).not.toContain('access-1')
  await t.wica.close()
  await t.close()
})

test('an expired token is refreshed once and the call goes through; a refused refresh asks for a new sign-in', async () => {
  const t = await setUp(searching('tax'))
  const ada = await t.person('ada')
  const id = await connect(ada, t.server, {})
  const agent = await t.wica.agents.create('ada', { name: 'Notes' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Search.' }])
  await t.settle()

  t.server.revokeAccess()
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Again.' }])
  await t.settle()
  expect(t.server.seen.tokenRequests.map((form) => form.get('grant_type'))).toEqual([
    'authorization_code',
    'refresh_token',
  ])
  expect(said(t.model.requests[3])).toContain('found tax')

  // The provider forgets every token: the Connector waits for someone to sign in again.
  t.server.revokeAll()
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Once more.' }])
  await t.settle()
  const listed = await ada('GET', '/api/connectors')
  expect(listed.body?.['connectors']).toEqual([expect.objectContaining({ id, status: 'sign-in' })])
  // The call no longer reaches the server.
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'And now?' }])
  await t.settle()
  expect(said(t.model.requests.at(-1))).toMatch(/no tool named notes__search/i)
  await t.wica.close()
  await t.close()
})

test("an organization's Connector reaches its members' agents, and only its admins manage it", async () => {
  const t = await setUp(searching('roadmap'))
  await t.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await t.ports.orgs.setMember('acme', { personId: 'ada', role: 'admin' })
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  const eve = await t.person('eve')

  expect(
    (
      await bob('POST', '/api/connectors', {
        name: 'x',
        url: MCP_URL,
        owner: { kind: 'organization', id: 'acme' },
      })
    ).status,
  ).toBe(403)
  const id = await connect(ada, t.server, { owner: { kind: 'organization', id: 'acme' } })
  const own = await ada('POST', '/api/connectors', { name: 'private', url: MCP_URL })
  expect(own.status).toBe(201)

  const bobs = await bob('GET', '/api/connectors')
  expect(bobs.body?.['connectors']).toEqual([
    expect.objectContaining({
      id,
      owner: { kind: 'organization', id: 'acme' },
      visibility: { level: 'organization', organizationId: 'acme' },
      manage: false,
    }),
  ])
  expect((await bob('PATCH', `/api/connectors/${id}`, { name: 'mine' })).status).toBe(403)
  expect((await bob('DELETE', `/api/connectors/${id}`)).status).toBe(403)
  expect((await eve('GET', '/api/connectors')).body).toEqual({ connectors: [] })
  expect((await eve('PATCH', `/api/connectors/${id}`, { name: 'mine' })).status).toBe(404)
  expect((await bob('PATCH', `/api/connectors/${own.body?.['id']}`, { name: 'x' })).status).toBe(
    404,
  )

  // Bob's agent uses the organization's Connector with the token an admin signed in with.
  const bobsAgent = await t.wica.agents.create('bob', { name: 'Planner' })
  const evesAgent = await t.wica.agents.create('eve', { name: 'Outsider' })
  if (!bobsAgent.ok || !evesAgent.ok) throw new Error('no agent')
  await t.wica.agents.send('bob', bobsAgent.value.id, [{ type: 'text', text: 'Roadmap?' }])
  await t.wica.agents.send('eve', evesAgent.value.id, [{ type: 'text', text: 'Roadmap?' }])
  await t.settle()
  const of = (agentId: string) => t.model.requests.filter((r) => r.conversationId === agentId)
  expect(toolNames(of(bobsAgent.value.id)[0])).toContain('notes__search')
  expect(said(of(bobsAgent.value.id)[1])).toContain('found roadmap')
  expect(toolNames(of(evesAgent.value.id)[0])).not.toContain('notes__search')
  expect(said(of(evesAgent.value.id)[1])).toMatch(/no tool named notes__search/i)

  // Once Bob leaves the organization, his agent no longer reaches it.
  await t.ports.orgs.removeMember('acme', 'bob')
  await t.wica.agents.send('bob', bobsAgent.value.id, [{ type: 'text', text: 'Still there?' }])
  await t.settle()
  expect(said(of(bobsAgent.value.id).at(-1))).toMatch(/no tool named notes__search/i)
  await t.wica.close()
  await t.close()
})

test("a server's notification wakes the agent that holds its connection", async () => {
  const t = await setUp(() => reply('Noted.'), { auth: 'none' })
  const ada = await t.person('ada')
  expect((await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })).status).toBe(201)
  const agent = await t.wica.agents.create('ada', { name: 'Watcher' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Watch my notes.' }])
  await t.settle()
  // The client opens its stream for notifications once the session starts.
  // A log message wakes no one, so it can tell when the stream is open.
  for (let i = 0; i < 100 && t.server.notify('notifications/message', { level: 'info' }) === 0; i++)
    await Bun.sleep(10)
  expect(t.server.notify('notifications/resources/updated', { uri: 'note://tax' })).toBe(1)
  for (let i = 0; i < 100 && t.model.requests.length < 2; i++) {
    await Bun.sleep(10)
    await t.settle()
  }
  const woken = said(t.model.requests[1])
  expect(woken).toContain('The MCP server notes sent a notification')
  expect(woken).toContain('note://tax')
  await t.wica.close()
  await t.close()
})

test("a server's question to the person waits, and the call goes on with the answer", async () => {
  const t = await setUp(
    (request, n) => (n === 0 ? callTool('c1', 'notes__share', {}) : reply('Shared.')),
    { auth: 'none' },
  )
  const ada = await t.person('ada')
  expect((await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })).status).toBe(201)
  const agent = await t.wica.agents.create('ada', { name: 'Sharer' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Share my note.' }])
  await t.settle()
  expect(t.model.requests).toHaveLength(1)

  const refused = await ada('POST', `/api/conversations/${agent.value.id}/tool-answers`, {
    callId: 'c1',
    answer: { q1: { action: 'accept', content: { name: { nested: true } } } },
  })
  expect(refused.status).toBe(400)
  const answered = await ada('POST', `/api/conversations/${agent.value.id}/tool-answers`, {
    callId: 'c1',
    answer: { q1: { action: 'accept', content: { name: 'Bob' } } },
  })
  expect(answered.status).toBe(204)
  await t.settle()
  expect(said(t.model.requests[1])).toContain('shared with Bob')
  await t.wica.close()
  await t.close()
})

test('a Connector with a key sends it to its server only, and the key never comes back', async () => {
  const t = await setUp(
    (request, n) => (n === 0 ? callTool('c1', 'notes__search', { query: 'key' }) : reply('Ok.')),
    { auth: 'key', key: 'the-key' },
  )
  const ada = await t.person('ada')
  const added = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  const id = added.body?.['id'] as string
  const keyed = await ada('PUT', `/api/connectors/${id}/key`, { value: 'the-key' })
  expect([keyed.status, keyed.body?.['auth'], keyed.body?.['status']]).toEqual([
    200,
    'key',
    'ready',
  ])
  expect(JSON.stringify(await ada('GET', '/api/connectors'))).not.toContain('the-key')
  const agent = await t.wica.agents.create('ada', { name: 'Keyed' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Search.' }])
  await t.settle()
  expect(said(t.model.requests[1])).toContain('found key')

  // Signing out forgets the key; the Connector waits for a new one.
  const out = await ada('DELETE', `/api/connectors/${id}/credential`)
  expect([out.status, out.body?.['status']]).toEqual([200, 'sign-in'])
  expect((await t.ports.secrets.list({ kind: 'person', id: 'ada' })).ok).toBe(true)
  const left = await t.ports.secrets.list({ kind: 'person', id: 'ada' })
  expect(left.ok && left.value).toEqual([])
  expect((await ada('DELETE', `/api/connectors/${id}`)).status).toBe(204)
  expect((await ada('GET', '/api/connectors')).body).toEqual({ connectors: [] })
  await t.wica.close()
  await t.close()
})

test('Wica refuses an address it does not connect, a taken name, and a sign-in it cannot keep', async () => {
  const t = await setUp(() => reply('Ok.'))
  const ada = await t.person('ada')
  expect(
    (await ada('POST', '/api/connectors', { name: 'notes', url: 'http://10.0.0.1/mcp' })).status,
  ).toBe(400)
  expect((await ada('POST', '/api/connectors', { name: 'Not A Name', url: MCP_URL })).status).toBe(
    400,
  )
  const added = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  expect(added.status).toBe(201)
  const again = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  expect([again.status, again.body?.['error']]).toEqual([409, 'NameTaken'])
  // The Machines MCP names its tools `machines__<tool>`: a Connector of that name would pass for
  // it, and a person's rule that allows machine tools would allow the Connector's.
  const machines = await ada('POST', '/api/connectors', { name: 'machines', url: MCP_URL })
  expect([machines.status, machines.body?.['error']]).toEqual([409, 'NameTaken'])
  const renamed = await ada('PATCH', `/api/connectors/${added.body?.['id']}`, { name: 'machines' })
  expect([renamed.status, renamed.body?.['error']]).toEqual([409, 'NameTaken'])

  // An authorization server that registers Wica with a secret: Wica would keep it in clear.
  t.server.settings.confidential = true
  const started = await ada('POST', `/api/connectors/${added.body?.['id']}/sign-in`)
  expect([started.status, started.body?.['error'], started.body?.['reason']]).toEqual([
    502,
    'SignInFailed',
    'ConfidentialClient',
  ])
  await t.close()
})

test('a sign-in finishes once, and only for the person who started it', async () => {
  const t = await setUp(() => reply('Ok.'))
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    visibility: { level: 'instance' },
  })
  const id = added.body?.['id'] as string
  const started = await ada('POST', `/api/connectors/${id}/sign-in`)
  const back = new URL(await t.server.approve(started.body?.['url'] as string))
  const path = `${back.pathname}${back.search}`
  expect((await bob('GET', path)).location).toBe('/settings/connectors?error=UnknownSignIn')
  // Bob's attempt used the sign-in up: Ada starts again.
  expect((await ada('GET', path)).location).toBe('/settings/connectors?error=UnknownSignIn')
  const second = await ada('POST', `/api/connectors/${id}/sign-in`)
  const backAgain = new URL(await t.server.approve(second.body?.['url'] as string))
  expect((await ada('GET', `${backAgain.pathname}${backAgain.search}`)).location).toBe(
    `/settings/connectors?connected=${id}`,
  )
  await t.close()
})

test('a sign-in started before its Connector moved to another address does not finish', async () => {
  const t = await setUp(() => reply('Ok.'))
  const ada = await t.person('ada')
  const added = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  const id = added.body?.['id'] as string
  const started = await ada('POST', `/api/connectors/${id}/sign-in`)
  const back = new URL(await t.server.approve(started.body?.['url'] as string))
  const moved = await ada('PATCH', `/api/connectors/${id}`, {
    url: 'https://elsewhere.example/mcp',
  })
  expect(moved.status).toBe(200)
  expect((await ada('GET', `${back.pathname}${back.search}`)).location).toBe(
    '/settings/connectors?error=UnknownSignIn',
  )
  // No token was kept for the Connector at its new address.
  expect(await t.ports.secrets.list({ kind: 'person', id: 'ada' })).toEqual({ ok: true, value: [] })
  await t.close()
})
