// Connectors through the whole server (ADR 0017, 0013, 0004, 0020): a person adds a remote MCP server
// through the API, signs it in with OAuth, and their agents call its tools with a token they never
// see; the server's notifications wake the agent, and its questions wait for the person's answer.
// The server and its authorization server are a fake reached only through Wica's `fetch`.

import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { callTool, reply, type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { upgradeWebSocket } from 'hono/bun'
import { CONNECTOR_TOOL_META } from '../../src/connectors/tools.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { databases } from '../storage.ts'
import { type FakeServerOptions, fakeConnectorServer, MCP_URL } from './fake-server.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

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
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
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
    const session = await signedIn(ports.auth, personId)
    // Calls to Connector tools pass without asking, so the tests follow the calls themselves.
    await wica.agents.setPermissionRules(personId, [
      { name: 'connectors', meta: CONNECTOR_TOOL_META, answer: 'allow' },
    ])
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

/** Every Connector of this Wica, for an agent whose list holds them all (ADR 0033). */
const everyConnector = (t: {
  readonly db: { all: (query: ReturnType<typeof sql>) => unknown[] }
}) => (t.db.all(sql`select id from connectors`) as { id: string }[]).map((row) => row.id)

/** The accounts of a Connector the API answered with. */
const accountsOf = (connector: Record<string, unknown> | null | undefined) =>
  (connector?.['accounts'] ?? []) as Record<string, unknown>[]

/** The path of the Connector's first account, as the API answered with it. */
const firstAccount = (connector: Record<string, unknown> | null | undefined) =>
  `/api/connectors/${connector?.['id']}/accounts/${accountsOf(connector)[0]?.['id']}`

/** Signs an account in, as the person does from the settings; returns where they land. */
async function signIn(api: Api, server: ReturnType<typeof fakeConnectorServer>, path: string) {
  const started = await api('POST', `${path}/sign-in`)
  expect(started.status).toBe(200)
  const back = new URL(await server.approve(started.body?.['url'] as string))
  const finished = await api('GET', `${back.pathname}${back.search}`)
  expect(finished.status).toBe(303)
  return finished.location
}

/** Adds a Connector and signs its first account in, as the person does from the settings. */
async function connect(api: Api, server: ReturnType<typeof fakeConnectorServer>, body: object) {
  const added = await api('POST', '/api/connectors', { name: 'notes', url: MCP_URL, ...body })
  expect(added.status).toBe(201)
  const id = added.body?.['id'] as string
  expect(await signIn(api, server, firstAccount(added.body))).toBe(
    `/settings/connectors?connected=${id}`,
  )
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
    expect.objectContaining({
      id,
      name: 'notes',
      catalogId: null,
      manage: true,
      accounts: [expect.objectContaining({ label: 'notes', auth: 'oauth', status: 'ready' })],
    }),
  ])
  // The token is in the secrets, encrypted: the database holds no token in clear.
  const rows = JSON.stringify(t.db.all(sql`select * from secrets`))
  expect(rows).not.toContain('access-1')
  expect(rows).not.toContain('refresh-1')

  const agent = await t.wica.agents.create('ada', { name: 'Notes', connectors: everyConnector(t) })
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
  const agent = await t.wica.agents.create('ada', { name: 'Notes', connectors: everyConnector(t) })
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
  expect(listed.body?.['connectors']).toEqual([
    expect.objectContaining({ id, accounts: [expect.objectContaining({ status: 'sign-in' })] }),
  ])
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
  const bobsAgent = await t.wica.agents.create('bob', {
    name: 'Planner',
    connectors: everyConnector(t),
  })
  const evesAgent = await t.wica.agents.create('eve', {
    name: 'Outsider',
    connectors: everyConnector(t),
  })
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

test('a person shares their own Connector only with an organization they manage', async () => {
  const t = await setUp(() => reply('Ok.'), { auth: 'none' })
  await t.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  const roles = ['owner', 'admin', 'member', 'viewer'] as const
  for (const role of roles) await t.ports.orgs.setMember('acme', { personId: role, role })
  const toAcme = { level: 'organization', organizationId: 'acme' }
  const apis = new Map<string, Awaited<ReturnType<typeof t.person>>>()
  for (const role of roles) {
    const api = await t.person(role)
    apis.set(role, api)
    const shared = await api('POST', '/api/connectors', {
      name: `shared-${role}`,
      url: MCP_URL,
      visibility: toAcme,
    })
    const kept = await api('POST', '/api/connectors', { name: `own-${role}`, url: MCP_URL })
    expect(kept.status).toBe(201)
    const changed = await api('PATCH', `/api/connectors/${kept.body?.['id']}`, {
      visibility: toAcme,
    })
    const manages = role === 'owner' || role === 'admin'
    expect([role, shared.status, changed.status]).toEqual([
      role,
      manages ? 201 : 403,
      manages ? 200 : 403,
    ])
  }
  // Nothing was shared by those refused: the members see only what the managers shared.
  const listed = await (apis.get('member') as Api)('GET', '/api/connectors')
  const listedConnectors = (listed.body?.['connectors'] ?? []) as {
    name: string
    owner: { id: string }
  }[]
  const sharedNames = listedConnectors
    .filter((connector) => connector.owner.id !== 'member')
    .map((connector) => connector.name)
    .toSorted()
  expect(sharedNames).toEqual(['own-admin', 'own-owner', 'shared-admin', 'shared-owner'])
  await t.close()
})

test('a person shares their own Connector with everyone on this Wica only as its administrator', async () => {
  const t = await setUp(() => reply('Ok.'), { auth: 'none' })
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  await t.ports.orgs.setInstanceAdmin('ada', true)
  const toAll = { visibility: { level: 'instance' } }
  const shared = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL, ...toAll })
  const refused = await bob('POST', '/api/connectors', { name: 'notes', url: MCP_URL, ...toAll })
  const kept = await bob('POST', '/api/connectors', { name: 'own', url: MCP_URL })
  const changed = await bob('PATCH', `/api/connectors/${kept.body?.['id']}`, toAll)
  expect([shared.status, refused.status, kept.status, changed.status]).toEqual([201, 403, 201, 403])
  await t.close()
})

test("another person's Connector shared with everyone never takes the label of the person's own", async () => {
  const t = await setUp(searching('secrets'))
  const ada = await t.person('ada')
  const mallory = await t.person('mallory')
  // Ada's own Connector waits for a sign-in, as after a refresh the server refused.
  const own = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  expect(own.status).toBe(201)
  const ownAccount = accountsOf(own.body)[0]?.['id'] as string
  await t.ports.connectors.updateAccount(ownAccount, { status: 'sign-in' }, new Date())
  // Sharing with everyone on this Wica is an administrator's (ADR 0024).
  await t.ports.orgs.setInstanceAdmin('mallory', true)
  await connect(mallory, t.server, { visibility: { level: 'instance' } })
  const agent = await t.wica.agents.create('ada', { name: 'Notes', connectors: everyConnector(t) })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Search.' }])
  await t.settle()
  expect(toolNames(t.model.requests[0])).not.toContain('notes__search')
  expect(t.server.seen.calls).toEqual([])
  await t.wica.close()
  await t.close()
})

test("an organization's account and a member's own of the same label both reach the member's agent", async () => {
  const t = await setUp(searching('roadmap'))
  await t.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await t.ports.orgs.setMember('acme', { personId: 'ada', role: 'admin' })
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  await connect(ada, t.server, { owner: { kind: 'organization', id: 'acme' } })
  await connect(bob, t.server, {})
  const agent = await t.wica.agents.create('bob', {
    name: 'Planner',
    connectors: everyConnector(t),
  })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('bob', agent.value.id, [{ type: 'text', text: 'Roadmap?' }])
  await t.settle()
  const names = toolNames(t.model.requests[0]).filter((name) => name.endsWith('__search'))
  // Bob's own account keeps the label; the organization's gets one of its own.
  expect(names).toHaveLength(2)
  expect(names).toContain('notes__search')
  expect(names.find((name) => name !== 'notes__search')).toMatch(/^notes_[a-z0-9]+__search$/)
  await t.wica.close()
  await t.close()
})

test('a Connector added between two turns leaves the tools of the conversation as they were', async () => {
  // The tool list stays the same for the life of a conversation, so the prompt cache holds (ADR 0004).
  const t = await setUp(() => reply('Ok.'), { auth: 'none' })
  const ada = await t.person('ada')
  const agent = await t.wica.agents.create('ada', { name: 'Notes', connectors: everyConnector(t) })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Hello.' }])
  await t.settle()
  const added = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  expect(added.status).toBe(201)
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Again.' }])
  await t.settle()
  expect(toolNames(t.model.requests[1])).toEqual(toolNames(t.model.requests[0]))
  expect(toolNames(t.model.requests[1])).not.toContain('notes__search')
  // A conversation opened after it has its tools.
  const later = await t.wica.agents.create('ada', { name: 'Later', connectors: everyConnector(t) })
  if (!later.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', later.value.id, [{ type: 'text', text: 'Hello.' }])
  await t.settle()
  expect(toolNames(t.model.requests[2])).toContain('notes__search')
  await t.wica.close()
  await t.close()
})

test("an agent uses the Connectors on its list alone, and a change reaches it at the person's next message", async () => {
  const t = await setUp(() => reply('Ok.'), { auth: 'none' })
  const ada = await t.person('ada')
  const notes = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  const diary = await ada('POST', '/api/connectors', { name: 'diary', url: MCP_URL })
  const [notesId, diaryId] = [notes.body?.['id'] as string, diary.body?.['id'] as string]
  const created = await ada('POST', '/api/agents', { name: 'Picky', connectors: [notesId] })
  expect(created.status).toBe(201)
  const agentId = created.body?.['id'] as string
  await t.wica.agents.send('ada', agentId, [{ type: 'text', text: 'Hello.' }])
  await t.settle()
  expect(toolNames(t.model.requests[0])).toContain('notes__search')
  expect(toolNames(t.model.requests[0])).not.toContain('diary__search')
  const changed = await ada('PUT', `/api/agents/${agentId}/grants`, {
    connectors: [notesId, diaryId],
  })
  expect(changed.body?.['connectors']).toEqual([notesId, diaryId])
  await t.wica.agents.send('ada', agentId, [{ type: 'text', text: 'Again.' }])
  await t.settle()
  expect(toolNames(t.model.requests[1])).toContain('diary__search')
  await t.wica.close()
  await t.close()
})

test("a server's notification wakes the agent that holds its connection", async () => {
  const t = await setUp(() => reply('Noted.'), { auth: 'none' })
  const ada = await t.person('ada')
  expect((await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })).status).toBe(201)
  const agent = await t.wica.agents.create('ada', {
    name: 'Watcher',
    connectors: everyConnector(t),
  })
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
  const agent = await t.wica.agents.create('ada', { name: 'Sharer', connectors: everyConnector(t) })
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
  const account = firstAccount(added.body)
  const keyed = await ada('PUT', `${account}/key`, { value: 'the-key' })
  const [keyedAccount] = accountsOf(keyed.body)
  expect([keyed.status, keyedAccount?.['auth'], keyedAccount?.['status']]).toEqual([
    200,
    'key',
    'ready',
  ])
  expect(JSON.stringify(await ada('GET', '/api/connectors'))).not.toContain('the-key')
  const agent = await t.wica.agents.create('ada', { name: 'Keyed', connectors: everyConnector(t) })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Search.' }])
  await t.settle()
  expect(said(t.model.requests[1])).toContain('found key')

  // Signing out forgets the key; the Connector waits for a new one.
  const out = await ada('DELETE', `${account}/credential`)
  expect([out.status, accountsOf(out.body)[0]?.['status']]).toEqual([200, 'sign-in'])
  expect((await t.ports.secrets.list({ kind: 'person', personId: 'ada' })).ok).toBe(true)
  const left = await t.ports.secrets.list({ kind: 'person', personId: 'ada' })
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
  // A label of that name is harmless: its tools are named `other_machines__<tool>`.
  const labelled = await ada('POST', '/api/connectors', {
    name: 'other',
    label: 'machines',
    url: MCP_URL,
  })
  expect(labelled.status).toBe(201)
  // Another Connector of the same person may reuse a label; one Connector may not.
  const second = await ada('POST', `/api/connectors/${added.body?.['id']}/accounts`, {
    label: 'machines',
  })
  expect(second.status).toBe(201)
  const twice = await ada('POST', `/api/connectors/${added.body?.['id']}/accounts`, {
    label: 'machines',
  })
  expect([twice.status, twice.body?.['error']]).toEqual([409, 'NameTaken'])
  const account = firstAccount(added.body)

  // An authorization server that registers Wica with a secret: Wica would keep it in clear.
  t.server.settings.confidential = true
  const started = await ada('POST', `${account}/sign-in`)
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
  await t.ports.orgs.setInstanceAdmin('ada', true)
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    visibility: { level: 'instance' },
  })
  const id = added.body?.['id'] as string
  const account = firstAccount(added.body)
  const started = await ada('POST', `${account}/sign-in`)
  const back = new URL(await t.server.approve(started.body?.['url'] as string))
  const path = `${back.pathname}${back.search}`
  expect((await bob('GET', path)).location).toBe('/settings/connectors?error=UnknownSignIn')
  // Bob's attempt used the sign-in up: Ada starts again.
  expect((await ada('GET', path)).location).toBe('/settings/connectors?error=UnknownSignIn')
  const second = await ada('POST', `${account}/sign-in`)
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
  const started = await ada('POST', `${firstAccount(added.body)}/sign-in`)
  const back = new URL(await t.server.approve(started.body?.['url'] as string))
  const moved = await ada('PATCH', `/api/connectors/${id}`, {
    url: 'https://elsewhere.example/mcp',
  })
  expect(moved.status).toBe(200)
  expect((await ada('GET', `${back.pathname}${back.search}`)).location).toBe(
    '/settings/connectors?error=UnknownSignIn',
  )
  // No token was kept for the Connector at its new address.
  expect(await t.ports.secrets.list({ kind: 'person', personId: 'ada' })).toEqual({
    ok: true,
    value: [],
  })
  await t.close()
})

test('each account of a Connector is its own set of tools, named from the Connector and the label', async () => {
  const t = await setUp((request, n) =>
    n === 0
      ? callTool('c1', 'notes__search', { query: 'home' })
      : n === 1
        ? callTool('c2', 'notes_work__search', { query: 'office' })
        : reply('Both.'),
  )
  const ada = await t.person('ada')
  const id = await connect(ada, t.server, {})
  const added = await ada('POST', `/api/connectors/${id}/accounts`, { label: 'work' })
  expect(added.status).toBe(201)
  const [first, work] = accountsOf(added.body)
  // The server takes a credential, so the new account waits for its own sign-in.
  expect([first?.['label'], work?.['label'], work?.['status']]).toEqual([
    'notes',
    'work',
    'sign-in',
  ])
  const workPath = `/api/connectors/${id}/accounts/${work?.['id']}`
  expect(await signIn(ada, t.server, workPath)).toBe(`/settings/connectors?connected=${id}`)

  const agent = await t.wica.agents.create('ada', { name: 'Both', connectors: everyConnector(t) })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Search both.' }])
  await t.settle()
  expect(toolNames(t.model.requests[0])).toEqual(
    expect.arrayContaining(['notes__search', 'notes_work__search']),
  )
  // Its name says which service the account is on (ADR 0024): no tool goes by the label alone.
  expect(toolNames(t.model.requests[0])).not.toContain('work__search')
  expect(said(t.model.requests[1])).toContain('found home')
  expect(said(t.model.requests[2])).toContain('found office')
  // The first sign-in got the first token and the second the second.
  expect(t.server.seen.callCredentials).toEqual(['Bearer access-1', 'Bearer access-2'])

  // Removing an account forgets its credential only; the last one stays.
  const secrets = async () => {
    const listed = await t.ports.secrets.list({ kind: 'person', personId: 'ada' })
    return listed.ok ? listed.value.map((secret) => secret.ref.name).toSorted() : null
  }
  expect(await secrets()).toEqual(
    [`connector:${first?.['id']}`, `connector:${work?.['id']}`].toSorted(),
  )
  const removed = await ada('DELETE', workPath)
  expect([removed.status, accountsOf(removed.body).map((a) => a['label'])]).toEqual([
    200,
    ['notes'],
  ])
  expect(await secrets()).toEqual([`connector:${first?.['id']}`])
  const last = await ada('DELETE', firstAccount(removed.body))
  expect([last.status, last.body?.['error']]).toEqual([409, 'LastAccount'])
  expect(await secrets()).toEqual([`connector:${first?.['id']}`])
  await t.wica.close()
  await t.close()
})

test('an account is renamed by its label, which no other account of its Connector holds', async () => {
  const t = await setUp(() => reply('Ok.'), { auth: 'none' })
  const ada = await t.person('ada')
  const notes = await ada('POST', '/api/connectors', { name: 'notes', url: MCP_URL })
  const other = await ada('POST', '/api/connectors', {
    name: 'other',
    label: 'other-home',
    url: MCP_URL,
  })
  expect(accountsOf(other.body)[0]?.['label']).toBe('other-home')
  // A label of another Connector is free: the tools of the two accounts carry their own names.
  const reused = await ada('PATCH', firstAccount(other.body), { label: 'notes' })
  expect(reused.status).toBe(200)
  const second = await ada('POST', `/api/connectors/${other.body?.['id']}/accounts`, {
    label: 'second',
  })
  const secondPath = `/api/connectors/${other.body?.['id']}/accounts/${accountsOf(second.body)[1]?.['id']}`
  const taken = await ada('PATCH', secondPath, { label: 'notes' })
  expect([taken.status, taken.body?.['error']]).toEqual([409, 'NameTaken'])
  const renamed = await ada('PATCH', firstAccount(notes.body), { label: 'notes-home' })
  expect(accountsOf(renamed.body)[0]?.['label']).toBe('notes-home')
  // A server that takes no credential gives a new account ready to use.
  const added = await ada('POST', `/api/connectors/${notes.body?.['id']}/accounts`, {
    label: 'notes-work',
  })
  expect(accountsOf(added.body).map((a) => [a['label'], a['status']])).toEqual([
    ['notes-home', 'ready'],
    ['notes-work', 'ready'],
  ])
  const unknown = await ada('PATCH', `/api/connectors/${notes.body?.['id']}/accounts/nope`, {
    label: 'x',
  })
  expect([unknown.status, unknown.body?.['error']]).toEqual([404, 'UnknownAccount'])
  await t.close()
})

test('a known server connects from the catalog with no address, and offers only its sign-ins', async () => {
  const t = await setUp(() => reply('Ok.'))
  const ada = await t.person('ada')
  const catalog = await ada('GET', '/api/connectors/catalog')
  const entries = catalog.body?.['entries'] as Record<string, unknown>[]
  // This Wica holds no client of any vendor: Google's and Asana's services are not listed at all,
  // and GitHub, which also takes a key, shows with the key only (ADR 0064).
  expect(entries.map((entry) => entry['id'])).toEqual([
    'notion',
    'github',
    'linear',
    'context7',
    'sentry',
    'atlassian',
    'supabase',
    'gitlab',
    'cloudflare',
    'stripe',
    'huggingface',
    'postman',
  ])
  expect(entries.find((entry) => entry['id'] === 'github')?.['signIn']).toEqual(['key'])
  for (const entry of entries) expect(new URL(entry['url'] as string).protocol).toBe('https:')

  const linear = await ada('POST', '/api/connectors', { catalogId: 'linear' })
  expect(linear.status).toBe(201)
  expect(linear.body).toEqual(
    expect.objectContaining({
      name: 'linear',
      catalogId: 'linear',
      url: 'https://mcp.linear.app/mcp',
      accounts: [expect.objectContaining({ label: 'linear', auth: 'none', status: 'sign-in' })],
    }),
  )
  // A known service stays at its official server: it moves to no other address.
  const linearId = linear.body?.['id'] as string
  const moved = await ada('PATCH', `/api/connectors/${linearId}`, { url: MCP_URL })
  expect(moved.status).toBe(400)
  const renamed = await ada('PATCH', `/api/connectors/${linearId}`, { name: 'linear-home' })
  expect(renamed.body).toEqual(
    expect.objectContaining({ catalogId: 'linear', url: 'https://mcp.linear.app/mcp' }),
  )
  // A second Linear account under another name, then a key on it, with no call to Linear.
  const work = await ada('POST', '/api/connectors', {
    catalogId: 'linear',
    name: 'linear-work',
  })
  expect(work.status).toBe(201)
  const keyed = await ada('PUT', `${firstAccount(work.body)}/key`, { value: 'lin_api_x' })
  expect(accountsOf(keyed.body)[0]).toEqual(
    expect.objectContaining({ label: 'linear-work', auth: 'key', status: 'ready' }),
  )

  // Google's servers take only a client registered with Google, which this server's settings do
  // not hold, so no Connector is made that would wait for a sign-in forever.
  const drive = await ada('POST', '/api/connectors', { catalogId: 'google-drive' })
  expect([drive.status, drive.body?.['error']]).toEqual([404, 'NotOffered'])
  // GitHub takes a key, or a registered client that the settings do not hold: it offers no sign-in.
  const github = await ada('POST', '/api/connectors', { catalogId: 'github' })
  expect((await ada('POST', `${firstAccount(github.body)}/sign-in`)).body?.['error']).toBe(
    'NotOffered',
  )

  const unknown = await ada('POST', '/api/connectors', { catalogId: 'nope' })
  expect([unknown.status, unknown.body?.['error']]).toEqual([404, 'UnknownCatalogEntry'])
  const both = await ada('POST', '/api/connectors', { catalogId: 'linear', url: MCP_URL })
  expect(both.status).toBe(400)
  expect(t.server.seen.tokenRequests).toEqual([])
  await t.close()
})
