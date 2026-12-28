// Connectors reached through a machine (ADR 0047): a person adds a Connector "through" one of the
// machines they may use, Wica keeps that machine's identifier, and every HTTP request of the
// Connector then goes through that machine, the agents' MCP calls and its OAuth sign-in alike,
// for whoever acts, as the authorization lets them use the machine. Wica reaches the fake server
// only through the machines here: its own `fetch` and the secrets' refuse every address. The
// machines are in-process links whose forwarding hands the request to the fake server; the real
// forwarding over the machine's protocol has its own tests.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply, type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { upgradeWebSocket } from 'hono/bun'
import { CONNECTOR_TOOL_META } from '../../src/connectors/tools.ts'
import { inProcessLinks } from '../../src/machines/adapters/in-process/links.ts'
import type { MachineConnection, MachineStore } from '../../src/machines/port.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { peopled } from '../storage.ts'
import { type FakeServerOptions, fakeConnectorServer, MCP_URL } from './fake-server.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const at = new Date('2026-12-16T10:00:00.000Z')
const closing: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).toReversed()) await close()
})

/** Refuses every address, as Wica's own way out must never reach the server here. */
const nowhere = (async () => {
  throw new TypeError('fetch failed: Wica reaches this server only through a machine')
}) as unknown as typeof fetch

async function pairMachine(store: MachineStore, owner: string, id: string, name: string) {
  const code = `CODE-${id}`
  await store.createPairing({
    id: `p-${id}`,
    code,
    secretHash: 'h',
    name,
    suite: 's',
    publicKey: `k-${id}`,
    description: null,
    callback: null,
    createdAt: at,
    expiresAt: new Date(at.getTime() + 60_000),
    machineId: null,
  })
  await store.approvePairing({ code, owner, machineId: id, now: at })
}

/**
 * Ada and Bob are members of Acme, Ada its admin, and each has a machine named `laptop`: Ada's is
 * `m-ada`, Bob's `m-bob`. Each request a machine forwards is written in `through` as
 * `<machine> <method> <path>`.
 */
async function setUp(script: Script, serverOptions: FakeServerOptions = { auth: 'none' }) {
  const { db, close } = await peopled.sqlite()
  closing.push(close)
  const server = fakeConnectorServer(serverOptions)
  const ports = sqlitePorts(db)
  const links = inProcessLinks()
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now: () => new Date(),
    fetch: nowhere,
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
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: model },
    quotas: { kind: 'none' },
    secrets,
    machines: { links },
    connectors: { fetch: nowhere },
    newId: () => `id-${++ids}`,
    background: (work) => {
      const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  closing.push(() => wica.close())
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
  await ports.orgs.setMember('acme', { personId: 'ada', role: 'admin' })
  await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await pairMachine(ports.machines, 'ada', 'm-ada', 'laptop')
  await pairMachine(ports.machines, 'bob', 'm-bob', 'laptop')

  const through: string[] = []
  const connections = new Map<string, MachineConnection>()
  /** The machine connects, and forwards each request to the fake server. */
  const online = (machineId: string, owner: string) => {
    const connection: MachineConnection = {
      machineId,
      owner,
      call: async () => ({ content: [] }),
      async forward(request, signal) {
        const url = new URL(request.url)
        through.push(`${machineId} ${request.method} ${url.pathname}`)
        const response = await server.fetch(
          new Request(request.url, {
            method: request.method,
            headers: [...request.headers],
            body: request.body,
            ...(signal ? { signal } : {}),
            duplex: 'half',
          } as RequestInit),
        )
        return {
          ok: true,
          value: {
            status: response.status,
            statusText: response.statusText,
            headers: [...response.headers],
            body: response.body ?? new ReadableStream({ start: (c) => c.close() }),
          },
        }
      },
      pushLocalServers: () => undefined,
      close: () => undefined,
    }
    connections.set(machineId, connection)
    links.attach(connection)
  }
  const offline = (machineId: string) => {
    const connection = connections.get(machineId)
    if (connection) links.detach(connection)
  }

  async function person(personId: string) {
    await ports.auth.people.create({ id: personId, name: personId, at })
    const session = await signedIn(ports.auth, personId)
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

  /** Has `personId`'s agent, given every Connector, answer one message; its model's requests. */
  async function ask(personId: string, text: string) {
    const connectors = await ports.connectors.visibleTo({ personId, organizationIds: ['acme'] })
    if (!connectors.ok) throw new Error('no Connectors')
    const agent = await wica.agents.create(personId, {
      name: `Agent of ${personId} ${Math.random()}`,
      connectors: connectors.value.map((c) => c.id),
    })
    if (!agent.ok) throw new Error('no agent')
    await wica.agents.send(personId, agent.value.id, [{ type: 'text', text }])
    await settle()
    return {
      id: agent.value.id,
      requests: () => model.requests.filter((r) => r.conversationId === agent.value.id),
    }
  }

  async function settle() {
    while (pending.size > 0) await Promise.all(pending)
  }

  return { wica, server, ports, model, person, online, offline, through, ask, settle }
}

/** Calls `notes__search` after each message of the person, and answers otherwise. */
const searching: Script = (request) =>
  request.view.at(-1)?.kind === 'message'
    ? callTool(`c${request.view.length}`, 'notes__search', { query: 'tax' })
    : reply('Done.')

const said = (request: ModelRequest | undefined) => JSON.stringify(request?.view ?? [])
const toolNames = (request: ModelRequest | undefined) => request?.tools.map((t) => t.name) ?? []
const machinesOf = (through: readonly string[]) => [...new Set(through.map((t) => t.split(' ')[0]))]

test('a Connector is reached through the machine of the identifier it kept, never another of the same name', async () => {
  const t = await setUp(searching)
  const ada = await t.person('ada')
  await t.person('bob')
  t.online('m-ada', 'ada')
  t.online('m-bob', 'bob')
  // Ada shares her laptop with Acme, so Bob may use it, beside his own laptop.
  await t.ports.machines.setMachineVisibility(
    'ada',
    'm-ada',
    {
      level: 'organization',
      organizationId: 'acme',
    },
    new Date(0),
  )
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    owner: { kind: 'organization', id: 'acme' },
    machine: 'laptop',
  })
  expect(added.status).toBe(201)
  expect(added.body?.['machine']).toBe('m-ada')

  const bobs = await t.ask('bob', 'Find my tax note.')
  expect(toolNames(bobs.requests()[0])).toContain('notes__search')
  expect(said(bobs.requests()[1])).toContain('found tax')
  expect(t.server.seen.calls).toHaveLength(1)
  // Bob's agent reached the server through Ada's laptop alone, never through his own laptop.
  expect(machinesOf(t.through)).toEqual(['m-ada'])
})

test('a person or an agent that may not use the machine never reaches the Connector through it', async () => {
  const t = await setUp(searching)
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  t.online('m-ada', 'ada')
  t.online('m-bob', 'bob')
  // Ada's laptop stays hers alone: Bob may not use it, nor name it when he adds a Connector.
  const refused = await bob('POST', '/api/connectors', {
    name: 'mine',
    url: MCP_URL,
    machine: 'm-ada',
  })
  expect(refused.status).toBe(404)
  expect(refused.body?.['error']).toBe('UnknownMachine')
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    owner: { kind: 'organization', id: 'acme' },
    machine: 'laptop',
  })
  expect(added.status).toBe(201)

  const bobs = await t.ask('bob', 'Find my tax note.')
  expect(toolNames(bobs.requests()[0])).not.toContain('notes__search')
  expect(said(bobs.requests()[1])).toMatch(/no tool named notes__search/i)
  expect(t.through).toEqual([])
  expect(t.server.seen.calls).toEqual([])

  // Ada's own agent may use her laptop, and reaches the server through it.
  const adas = await t.ask('ada', 'Find my tax note.')
  expect(said(adas.requests()[1])).toContain('found tax')
  expect(machinesOf(t.through)).toEqual(['m-ada'])
})

test('a Connector whose machine went offline fails clearly, for the agent and for a sign-in', async () => {
  const t = await setUp(searching, { auth: 'oauth' })
  const ada = await t.person('ada')
  t.online('m-ada', 'ada')
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    machine: 'laptop',
  })
  expect(added.status).toBe(201)
  const id = added.body?.['id'] as string
  const account = (added.body?.['accounts'] as { id: string }[] | undefined)?.[0]?.id
  // Signs in while the machine is online, and the agent lists the tools through it.
  const started = await ada('POST', `/api/connectors/${id}/accounts/${account}/sign-in`)
  expect(started.status).toBe(200)
  const back = new URL(await t.server.approve(started.body?.['url'] as string))
  expect((await ada('GET', `${back.pathname}${back.search}`)).location).toBe(
    `/settings/connectors?connected=${id}`,
  )
  const first = await t.ask('ada', 'Find my tax note.')
  expect(said(first.requests()[1])).toContain('found tax')

  t.offline('m-ada')
  await t.wica.agents.send('ada', first.id, [{ type: 'text', text: 'Again.' }])
  await t.settle()
  expect(said(first.requests().at(-1))).toContain('The machine laptop is offline.')

  const again = await ada('POST', `/api/connectors/${id}/accounts/${account}/sign-in`)
  expect(again.status).toBe(502)
  expect(again.body).toEqual({
    error: 'MachineUnreachable',
    reason: 'The machine laptop is offline.',
  })
})

test("a Connector's OAuth sign-in and its refresh go through its machine", async () => {
  const t = await setUp(searching, { auth: 'oauth' })
  const ada = await t.person('ada')
  t.online('m-ada', 'ada')
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    machine: 'laptop',
  })
  const id = added.body?.['id'] as string
  const account = (added.body?.['accounts'] as { id: string }[] | undefined)?.[0]?.id
  const started = await ada('POST', `/api/connectors/${id}/accounts/${account}/sign-in`)
  expect(started.status).toBe(200)
  // Discovery and registration went through the machine, as Wica's own way out reaches nothing.
  expect(t.through).toEqual(
    expect.arrayContaining([
      'm-ada GET /.well-known/oauth-authorization-server',
      'm-ada POST /register',
    ]),
  )
  const back = new URL(await t.server.approve(started.body?.['url'] as string))
  const finished = await ada('GET', `${back.pathname}${back.search}`)
  expect(finished.location).toBe(`/settings/connectors?connected=${id}`)
  expect(t.through).toContain('m-ada POST /token')

  const agent = await t.ask('ada', 'Find my tax note.')
  t.server.revokeAccess()
  await t.wica.agents.send('ada', agent.id, [{ type: 'text', text: 'Again.' }])
  await t.settle()
  expect(t.server.seen.tokenRequests.map((form) => form.get('grant_type'))).toEqual([
    'authorization_code',
    'refresh_token',
  ])
  expect(said(agent.requests().at(-1))).toContain('found tax')
  expect(t.through.filter((line) => line === 'm-ada POST /token')).toHaveLength(2)
  expect(machinesOf(t.through)).toEqual(['m-ada'])
})

// A Connector's credential goes through a machine only for someone who may manage it
// (ADR 0054): checked when the Connector is given its machine or a credential, at each request,
// and at every change, even one that keeps the machine. Ada's own OAuth tokens through her own
// laptop are the test above.

const WITHHELD =
  'Wica does not send this key or sign-in through the machine laptop, because the person whose machine it is does not manage it.'

/** Ada adds Acme's Connector through Bob's laptop, which Bob shares with Acme, and gives it a key. */
async function acmeKeyedThroughBob(t: Awaited<ReturnType<typeof setUp>>) {
  const ada = await t.person('ada')
  await t.person('bob')
  // Bob manages Acme's secrets as its admin, so its credential may go through his machine.
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  t.online('m-bob', 'bob')
  await t.ports.machines.setMachineVisibility(
    'bob',
    'm-bob',
    {
      level: 'organization',
      organizationId: 'acme',
    },
    new Date(0),
  )
  const added = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    owner: { kind: 'organization', id: 'acme' },
    machine: 'm-bob',
  })
  expect(added.status).toBe(201)
  const id = added.body?.['id'] as string
  const account = (added.body?.['accounts'] as { id: string }[] | undefined)?.[0]?.id
  // Bob, an admin of Acme, manages its secrets, so the key may go through his laptop.
  const keyed = await ada('PUT', `/api/connectors/${id}/accounts/${account}/key`, { value: 'k' })
  expect(keyed.status).toBe(200)
  return { ada, id }
}

test("a person's Connector credential is not sent through another person's machine, even one shared with them", async () => {
  const t = await setUp(searching, { auth: 'key', key: 'k' })
  const ada = await t.person('ada')
  await t.person('bob')
  t.online('m-bob', 'bob')
  // Bob lets Acme's members use his laptop, so Ada may use it.
  await t.ports.machines.setMachineVisibility(
    'bob',
    'm-bob',
    {
      level: 'organization',
      organizationId: 'acme',
    },
    new Date(0),
  )
  // A Connector without a credential may go through it: nothing secret would pass.
  const through = await ada('POST', '/api/connectors', {
    name: 'notes',
    url: MCP_URL,
    machine: 'm-bob',
  })
  expect(through.status).toBe(201)
  const id = through.body?.['id'] as string
  const account = (through.body?.['accounts'] as { id: string }[] | undefined)?.[0]?.id
  // Ada's key would go through Bob's laptop, and Bob may not use Ada's secrets.
  const keyed = await ada('PUT', `/api/connectors/${id}/accounts/${account}/key`, { value: 'k' })
  expect(keyed.status).toBe(403)
  expect(keyed.body).toEqual({ error: 'SecretWithheld', reason: WITHHELD })

  // A Connector reached directly with Ada's key cannot move to Bob's laptop either.
  const direct = await ada('POST', '/api/connectors', { name: 'diary', url: MCP_URL })
  const directId = direct.body?.['id'] as string
  const directAccount = (direct.body?.['accounts'] as { id: string }[] | undefined)?.[0]?.id
  const directKey = await ada('PUT', `/api/connectors/${directId}/accounts/${directAccount}/key`, {
    value: 'k',
  })
  expect(directKey.status).toBe(200)
  const moved = await ada('PATCH', `/api/connectors/${directId}`, { machine: 'm-bob' })
  expect(moved.status).toBe(403)
  expect(moved.body?.['error']).toBe('SecretWithheld')
  expect((await ada('GET', '/api/connectors')).body?.['connectors']).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: directId, machine: null })]),
  )
  expect(t.through).toEqual([])
})

test('a person who loses the right to a secret stops carrying it at the next request', async () => {
  const t = await setUp(searching, { auth: 'key', key: 'k' })
  await acmeKeyedThroughBob(t)
  const agent = await t.ask('ada', 'Find my tax note.')
  expect(said(agent.requests()[1])).toContain('found tax')
  expect(t.server.seen.calls).toHaveLength(1)

  // Bob becomes a member of Acme, who uses its secrets without managing them; nobody changes the
  // Connector.
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const before = t.through.length
  await t.wica.agents.send('ada', agent.id, [{ type: 'text', text: 'Again.' }])
  await t.settle()
  expect(said(agent.requests().at(-1))).toContain(WITHHELD)
  expect(t.through.slice(before)).toEqual([])
  expect(t.server.seen.calls).toHaveLength(1)
})

test('a change that keeps the machine checks it again', async () => {
  const t = await setUp(searching, { auth: 'key', key: 'k' })
  const { ada, id } = await acmeKeyedThroughBob(t)
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const renamed = await ada('PATCH', `/api/connectors/${id}`, { name: 'acme-notes' })
  expect(renamed.status).toBe(403)
  expect(renamed.body).toEqual({ error: 'SecretWithheld', reason: WITHHELD })
  // Reaching the server directly drops the machine, and so the check.
  const direct = await ada('PATCH', `/api/connectors/${id}`, { name: 'acme-notes', machine: null })
  expect(direct.status).toBe(200)
})
