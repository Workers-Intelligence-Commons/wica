// Every way into Wica asks the authorization (ADR 0020): each route of the API and of the
// administration, each tool of the Wica MCP, and each stream that opens. A server whose authorization
// answers no to everything must refuse every one of them, after asking.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { reply } from '@workers-intelligence-commons/testing'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { Action, Authorization } from '../src/authz/port.ts'
import { WICA_MCP_TOOLS } from '../src/wica-mcp/server.ts'
import { fail, ok } from '../src/result.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

/** Wica's real authorization, which records each action asked and can be made to refuse all. */
const gate = { refuseAll: false, unavailable: false, asked: [] as Action[] }
const recording = (real: Authorization): Authorization => ({
  async may(principal, action, resource) {
    gate.asked.push(action)
    if (gate.unavailable) return fail({ _tag: 'RightsUnavailable', cause: 'down' })
    return gate.refuseAll ? ok(false) : real.may(principal, action, resource)
  },
  limits: (principal) => real.limits(principal),
  isGuest: (personId) => real.isGuest(personId),
})

let wica: RunningWica
let cookie: string
let apiKey: string
let agentId: string
let threadId: string
let fileId: string
let thingId: string

const asPerson = (path: string, init: RequestInit = {}) =>
  fetch(`${wica.url}${path}`, {
    ...init,
    headers: { cookie, 'content-type': 'application/json', ...init.headers },
  })

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Noted.'), {
    authorization: recording,
    machines: true,
  })
  cookie = await wica.launch()
  const key = await asPerson('/auth/api-keys', {
    method: 'POST',
    body: JSON.stringify({ name: 'walk', rights: ['wica'] }),
  })
  apiKey = ((await key.json()) as { token: string }).token
  const agent = await asPerson('/api/agents', {
    method: 'POST',
    body: JSON.stringify({ name: 'Walker' }),
  })
  agentId = ((await agent.json()) as { id: string }).id
  const thread = await asPerson('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ title: 'A question' }),
  })
  threadId = ((await thread.json()) as { id: string }).id
  const file = await asPerson(`/api/conversations/${threadId}/files?name=a.txt`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: 'a file',
  })
  fileId = ((await file.json()) as { id: string }).id
  const thing = await asPerson(`/api/conversations/${threadId}/shelf`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Letter', text: 'Dear all' }),
  })
  thingId = ((await thing.json()) as { id: string }).id
  await wica.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await wica.ports.orgs.setMember('acme', { personId: 'local', role: 'owner' })
  await wica.ports.orgs.setInstanceAdmin('local', true)
})

afterAll(async () => {
  gate.refuseAll = false
  await wica.settle()
  await wica.stop()
})

/** A path of a route with its parameters filled with things that exist. */
function filled(path: string): string {
  return path
    .replace(':conversation', threadId)
    .replace(':agent', agentId)
    .replace(':kind/:id', `agent/${agentId}`)
    .replace(':file', fileId)
    .replace(':thing', thingId)
    .replace(':version', '1')
    .replace(':text', 'terms')
    .replace(':timer', 'timer-1')
    .replace(':org', 'acme')
    .replace(':person', 'local')
    .replace(':stream', encodeURIComponent(indexStream('local')))
}

/**
 * The routes no session reaches, each for its reason. A provider sends the browser back to the
 * model sign-in's page on 127.0.0.1, where the session's cookie of `localhost` does not go: the
 * state proves the sign-in, which asks the authorization again before it keeps anything. The page
 * the browser goes on to asks how that sign-in ended, with the same state.
 */
const OPEN_ROUTES = ['GET /api/models/sign-ins/callback', 'GET /api/models/sign-ins/back']

describe('a server whose authorization refuses everything', () => {
  test('refuses every route of the API and of the administration, after asking', async () => {
    const routes = wica.app.routes.filter(
      (r) =>
        r.path.startsWith('/api/') &&
        r.method !== 'ALL' &&
        !r.path.endsWith('*') &&
        !OPEN_ROUTES.includes(`${r.method} ${r.path}`),
    )
    // The walk covers what the API serves, not a list that could fall behind it.
    expect(routes.length).toBeGreaterThan(40)
    gate.refuseAll = true
    const answers: string[] = []
    for (const route of routes) {
      gate.asked = []
      const response = await asPerson(filled(route.path), {
        method: route.method,
        ...(route.method === 'GET' ? {} : { body: '{}' }),
      })
      const answer = `${route.method} ${route.path} ${response.status} asked:${gate.asked.length > 0}`
      answers.push(answer)
    }
    gate.refuseAll = false
    // Someone else's agent looks unknown (404); anything else is forbidden (403).
    for (const answer of answers) expect(answer).toMatch(/ (403|404) asked:true$/)
  })

  test('refuses every route of the machines that acts for a person, after asking', async () => {
    // A machine asks to pair, follows or stops its pairing with the pairing's secret, and connects
    // with its key: none of these acts for a person.
    const machineOwn = new Set([
      'POST /machines/pairings',
      'GET /machines/pairings/:id',
      'DELETE /machines/pairings/:id',
    ])
    const routes = wica.app.routes.filter(
      (r) =>
        r.path.startsWith('/machines/') &&
        r.method !== 'ALL' &&
        !r.path.startsWith('/machines/connect/') &&
        r.path !== '/machines/suites' &&
        !machineOwn.has(`${r.method} ${r.path}`),
    )
    expect(routes.length).toBeGreaterThanOrEqual(8)
    gate.refuseAll = true
    const answers: string[] = []
    for (const route of routes) {
      gate.asked = []
      const response = await asPerson(filled(route.path).replace(':id', 'm1'), {
        method: route.method,
        ...(route.method === 'GET' ? {} : { body: '{}' }),
      })
      answers.push(
        `${route.method} ${route.path} ${response.status} asked:${gate.asked.length > 0}`,
      )
    }
    gate.refuseAll = false
    for (const answer of answers) expect(answer).toMatch(/ 403 asked:true$/)
  })

  test('refuses every tool of the Wica MCP, after asking', async () => {
    const client = new Client({ name: 'walk', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${wica.url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${apiKey}` } },
      }),
    )
    gate.refuseAll = true
    for (const tool of WICA_MCP_TOOLS) {
      gate.asked = []
      const result = await client.callTool({
        name: tool.name,
        arguments: { agent: agentId, text: 'Hello', note: 'Later', inMinutes: 5 },
      })
      expect({ tool: tool.name, isError: result.isError, asked: gate.asked.length > 0 }).toEqual({
        tool: tool.name,
        isError: true,
        asked: true,
      })
    }
    gate.refuseAll = false
    await client.close()
  })

  test('opens no stream, over HTTP or a socket', async () => {
    gate.refuseAll = true
    for (const stream of [indexStream('local'), `conversation:${agentId}`]) {
      for (const path of ['', '/socket']) {
        gate.asked = []
        const response = await asPerson(`/api/streams/${encodeURIComponent(stream)}${path}`)
        expect([response.status, gate.asked.length > 0]).toEqual([403, true])
      }
    }
    gate.refuseAll = false
  })
})

describe('the same server with its real authorization', () => {
  test('tells the machines it cannot read the rights apart from a refusal', async () => {
    gate.unavailable = true
    const status = (await asPerson('/machines/endpoints')).status
    gate.unavailable = false
    expect(status).toBe(503)
  })

  test('lets its person manage machines, and not an API key for agents', async () => {
    const key = await asPerson('/auth/api-keys', {
      method: 'POST',
      body: JSON.stringify({ name: 'agents only', rights: ['agents'] }),
    })
    const { token } = (await key.json()) as { token: string }
    const asKey = (path: string, init: RequestInit = {}) =>
      fetch(`${wica.url}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      })
    const endpoint = { name: 'notes', url: 'https://mcp.example.com/mcp' }
    expect((await asPerson('/machines/endpoints')).status).toBe(200)
    expect((await asKey('/machines/endpoints')).status).toBe(403)
    expect(
      (await asKey('/machines/endpoints', { method: 'POST', body: JSON.stringify(endpoint) }))
        .status,
    ).toBe(403)
    expect(
      (await asKey('/machines/pairings/approve', { method: 'POST', body: '{"code":"X"}' })).status,
    ).toBe(403)
    expect((await asKey('/api/agents')).status).toBe(200)
    const share = (organizationId: string) =>
      asPerson('/machines/nope/visibility', {
        method: 'PUT',
        body: JSON.stringify({ level: 'organization', organizationId }),
      })
    // A machine is shared only with an organization its person belongs to.
    expect([(await share('acme')).status, (await share('initech')).status]).toEqual([404, 403])
  })

  test('lets its person through the routes the walk refused', async () => {
    expect((await asPerson(`/api/agents/${agentId}`)).status).toBe(200)
    expect(
      (await asPerson(`/api/streams/${encodeURIComponent(indexStream('local'))}`)).status,
    ).toBe(200)
    expect((await asPerson('/api/admin/organizations/acme')).status).toBe(200)
  })
})

describe('the administration of a Wica', () => {
  test("has no route that returns another person's conversations (ADR 0027, 0040)", async () => {
    // Bob has a conversation and an agent whose words only he may read.
    await wica.ports.auth.people.create({ id: 'bob', name: 'Bob', at: new Date() })
    await wica.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
    const secret = 'the-words-of-bob-nobody-else-reads'
    const thread = await wica.runtime.agents.startConversation('bob', `title ${secret}`)
    const agent = await wica.runtime.agents.create('bob', { name: `agent-${secret}` })
    if (!thread.ok || !agent.ok) throw new Error('nothing created')
    await wica.runtime.agents.send('bob', thread.value.id, [{ type: 'text', text: secret }])
    await wica.settle()
    // The person who asks administers this Wica and owns Bob's organization.
    const routes = wica.app.routes.filter(
      (r) => r.path.startsWith('/api/admin/') && r.method === 'GET',
    )
    expect(routes.length).toBeGreaterThan(8)
    for (const route of routes)
      for (const person of ['local', 'bob']) {
        const response = await asPerson(filled(route.path.replace(':person', person)))
        const body = await response.text()
        expect([route.path, response.status < 500, body.includes(secret)]).toEqual([
          route.path,
          true,
          false,
        ])
      }
  })
})
