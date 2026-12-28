// A person registers an MCP server at an address, and the agents reach it through the Machines
// MCP like a paired machine. The server answers in memory, through the fetch the links use.

import { expect, test } from 'bun:test'
import { createMcpHandler, Server } from '@modelcontextprotocol/server'
import { defaultSuite, webSuites } from '../src/protocol/suites/index.ts'
import { upgradeWebSocket } from 'hono/bun'
import { createWica, machinesAccess } from '../src/index.ts'
import { inProcessLinks, withEndpointLinks } from '../src/platform/links.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { arrive } from './fixtures/signed-in.ts'
import { peopled } from './storage.ts'
import { closed } from './auth/fake-sign-in.ts'

const now = () => new Date()

/** An MCP server at `https://build.example.test/mcp` whose tools answer their name and input. */
const server = createMcpHandler(() => {
  const mcp = new Server({ name: 'build', version: '0.0.0' }, { capabilities: { tools: {} } })
  mcp.setRequestHandler('tools/list', async () => ({ tools: [] }))
  mcp.setRequestHandler('tools/call', async (request) => ({
    content: [{ type: 'text', text: JSON.stringify(request.params) }],
  }))
  return mcp
})

async function setUp(allow: (url: URL) => boolean) {
  const { db, close } = await peopled.sqlite()
  const ports = sqlitePorts(db)
  const sockets = inProcessLinks()
  const links = withEndpointLinks(ports.machines, sockets, {
    fetch: async (url, init) => {
      if (new URL(url).hostname !== 'build.example.test') throw new TypeError('fetch failed')
      return server.fetch(new Request(url, init))
    },
  })
  const wica = createWica({
    ports,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    now,
    machines: {
      links,
      sockets: {
        kind: 'here',
        host: sockets,
        suites: webSuites,
        suite: defaultSuite,
        upgradeWebSocket,
      },
      suites: webSuites,
      suite: defaultSuite,
      endpoints: { allow },
    },
  })
  const ada = await arrive(ports.auth, 'ada')
  const request = (method: string, path: string, body?: unknown) =>
    wica.request(path, {
      method,
      headers: { ...ada, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  return { request, access: machinesAccess({ store: ports.machines, links, now }), close }
}

test('a registered endpoint is listed, and the Machines MCP calls it like a machine', async () => {
  const { request, access, close } = await setUp((url) => url.protocol === 'https:')
  expect(
    (await request('POST', '/machines/endpoints', { name: 'x', url: 'http://10.0.0.1/mcp' }))
      .status,
  ).toBe(400)
  const created = await request('POST', '/machines/endpoints', {
    name: 'build',
    url: 'https://build.example.test/mcp',
  })
  expect(created.status).toBe(201)
  const { id } = (await created.json()) as { id: string }
  await request('POST', '/machines/endpoints', { name: 'down', url: 'https://down.example.test/' })

  const listed = (await (await request('GET', '/machines/endpoints')).json()) as {
    endpoints: { name: string; online: boolean }[]
  }
  expect(listed.endpoints.map((e) => [e.name, e.online])).toEqual([
    ['build', true],
    ['down', false],
  ])

  const result = await access.calls.call({
    owner: 'ada',
    machine: 'build',
    tool: 'run_command',
    input: { command: 'make' },
    mode: { kind: 'awaited' },
    conversationId: 'c1',
    askedBy: [],
  })
  const text = result.ok ? (result.value.content[0] as { text: string }).text : result.failure._tag
  expect(JSON.parse(text)).toEqual({ name: 'run_command', arguments: { command: 'make' } })

  const offline = await access.calls.call({
    owner: 'ada',
    machine: 'down',
    tool: 'run_command',
    input: {},
    mode: { kind: 'awaited' },
    conversationId: 'c1',
    askedBy: [],
  })
  expect(offline.ok ? 'ok' : offline.failure._tag).toBe('MachineOffline')

  expect((await request('DELETE', `/machines/endpoints/${id}`)).status).toBe(204)
  const gone = await access.calls.find('ada', 'build')
  expect(gone.ok ? 'ok' : gone.failure._tag).toBe('UnknownMachine')
  await close()
})

test('an address Wica does not allow is refused', async () => {
  const { request, close } = await setUp(() => false)
  const refused = await request('POST', '/machines/endpoints', {
    name: 'build',
    url: 'https://build.example.test/mcp',
  })
  expect(refused.status).toBe(400)
  await close()
})
