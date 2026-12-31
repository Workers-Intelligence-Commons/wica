// The Wica MCP (ADR 0017) on a real server, reached by MCP clients with a bearer token from Wica's
// OAuth server or an API key.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { reply } from '@workers-intelligence-commons/testing'
import { answerState } from '../src/agents/answer.ts'
import { readTaskId, taskId } from '../src/wica-mcp/tasks.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

let wica: RunningWica
let cookie: string
let apiKey: string

const asPerson = (path: string, init: RequestInit = {}) =>
  fetch(`${wica.url}${path}`, {
    ...init,
    headers: { cookie, 'content-type': 'application/json', ...init.headers },
  })

async function connect(token: string) {
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${wica.url}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  )
  return client
}

const structured = (result: unknown) =>
  (result as { structuredContent: Record<string, unknown> }).structuredContent

/** The 2026-07-28 revision's envelope of a client that supports the tasks extension. */
const MODERN = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '0' },
  'io.modelcontextprotocol/clientCapabilities': {
    extensions: { 'io.modelcontextprotocol/tasks': {} },
  },
}

/** Sends a JSON-RPC request to the Wica MCP, as a 2025-11-25 client, or with `envelope`. */
async function rpc(
  token: string,
  method: string,
  params: Record<string, unknown>,
  envelope?: Record<string, unknown>,
) {
  const response = await fetch(`${wica.url}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': envelope ? '2026-07-28' : '2025-11-25',
      ...(envelope ? { 'mcp-method': method } : {}),
      // The 2026-07-28 revision repeats the method and the name it acts on in headers.
      ...(envelope ? { 'mcp-name': String(params.name ?? params.taskId) } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: envelope ? { ...params, _meta: envelope } : params,
    }),
  })
  const text = await response.text()
  const data = text.startsWith('{') ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? '')
  return JSON.parse(data) as { result?: Record<string, unknown>; error?: { message: string } }
}

async function until<A>(look: () => Promise<A>, done: (value: A) => boolean, ms = 3000) {
  const end = performance.now() + ms
  for (;;) {
    const value = await look()
    if (done(value)) return value
    if (performance.now() > end) throw new Error(`timed out: ${JSON.stringify(value)}`)
    await Bun.sleep(10)
  }
}

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Done, Ada.'))
  cookie = await wica.launch()
  const key = await asPerson('/auth/api-keys', {
    method: 'POST',
    body: JSON.stringify({ name: 'MCP test', rights: ['agents'] }),
  })
  apiKey = ((await key.clone().json()) as { token: string }).token
  // A program asks about what it changes (ADR 0084): the person lets it do these two.
  const { key: made } = (await key.clone().json()) as { key: { id: string } }
  for (const action of ['send_to_conversation', 'set_agent_timer'])
    await allows(`key:${made.id}`, action)
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

const permissionsOf = (program: string) =>
  `/api/settings/programs/${encodeURIComponent(program)}/permissions`
const allows = async (program: string, action: string) => {
  const set = await asPerson(permissionsOf(program), {
    method: 'PUT',
    body: JSON.stringify({ action, answer: 'yolo' }),
  })
  expect(set.ok).toBe(true)
}

const newAgent = async (name: string) => {
  const response = await asPerson('/api/agents', { method: 'POST', body: JSON.stringify({ name }) })
  return ((await response.json()) as { id: string }).id
}

describe('the Wica MCP', () => {
  test('refuses a request without a bearer token and points to the OAuth metadata', async () => {
    const response = await fetch(`${wica.url}/mcp`, { method: 'POST', headers: { cookie } })
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${wica.url}/.well-known/oauth-protected-resource"`,
    )
  })

  test('lists the tools, lists the agents and sets a timer', async () => {
    const agent = await newAgent('Planner')
    const client = await connect(apiKey)
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual([
      'list_agents',
      'send_message',
      'read_conversation',
      'set_timer',
    ])
    const listed = structured(await client.callTool({ name: 'list_agents', arguments: {} }))
    expect(listed.agents).toContainEqual({ id: agent, name: 'Planner', stopped: false })
    const timer = structured(
      await client.callTool({
        name: 'set_timer',
        arguments: { agent, note: 'Plan the week', inMinutes: 30 },
      }),
    )
    expect(timer.everyMs).toBeNull()
    const refused = await client.callTool({
      name: 'set_timer',
      arguments: { agent: 'nobody', note: 'x', inMinutes: 1 },
    })
    expect(refused.isError).toBe(true)
    await client.close()
  })

  test('sends a message without tasks, and the answer is read from the position it gives', async () => {
    const agent = await newAgent('Plain')
    const client = await connect(apiKey)
    const sent = structured(
      await client.callTool({ name: 'send_message', arguments: { agent, text: 'Hi' } }),
    )
    expect(sent.status).toBe('sent')
    const read = await until(
      async () =>
        structured(
          await client.callTool({
            name: 'read_conversation',
            arguments: { agent, after: sent.readAfter },
          }),
        ),
      (r) => (r.items as { kind: string }[]).some((i) => i.kind === 'answer'),
    )
    expect(
      (read.items as { kind: string; text?: string }[])
        .filter((i) => i.kind === 'message' || i.kind === 'answer')
        .map((i) => `${i.kind}: ${i.text}`),
    ).toEqual(['message: Hi', 'answer: Done, Ada.'])
    await client.close()
  })

  test('a call repeated with the name its client gave it acts once', async () => {
    const client = await connect(apiKey)
    const [agent] = structured(await client.callTool({ name: 'list_agents', arguments: {} }))
      .agents as { id: string }[]
    const count = async (text: string) => {
      const read = structured(
        await client.callTool({ name: 'read_conversation', arguments: { agent: agent?.id } }),
      )
      return JSON.stringify(read.items).split(text).length - 1
    }
    const send = (text: string, call?: string) =>
      client.callTool({
        name: 'send_message',
        arguments: { agent: agent?.id, text, ...(call === undefined ? {} : { call }) },
      })
    const first = structured(await send('Once only please', 'm-1'))
    expect(structured(await send('Once only please', 'm-1'))).toEqual(first)
    await send('Another message', 'm-2')
    expect((await send('Not the same', 'm-1')).isError).toBe(true)
    expect(await count('Once only please')).toBe(1)
    expect(await count('Another message')).toBe(1)
    expect(await count('Not the same')).toBe(0)
    const timer = () =>
      client.callTool({
        name: 'set_timer',
        arguments: { agent: agent?.id, note: 'Water the plants', inMinutes: 600, call: 't-1' },
      })
    expect(structured(await timer()).id).toBe(structured(await timer()).id as string)
    await client.close()
  })

  test('sends a message as a 2025-11-25 task, followed until the agent answers', async () => {
    const agent = await newAgent('Tasks 2025')
    const created = await rpc(apiKey, 'tools/call', {
      name: 'send_message',
      arguments: { agent, text: 'Hello' },
      task: { ttl: 60_000 },
    })
    const task = created.result?.task as { taskId: string; status: string }
    expect(task.status).toBe('working')
    const got = await until(
      () => rpc(apiKey, 'tasks/get', { taskId: task.taskId }),
      (r) => r.result?.status === 'completed',
    )
    expect(got.result?.taskId).toBe(task.taskId)
    const result = await rpc(apiKey, 'tasks/result', { taskId: task.taskId })
    expect(result.result?.content).toEqual([{ type: 'text', text: 'Done, Ada.' }])
  })

  test('sends a message as a task of the 2026-07-28 extension', async () => {
    // The MCP SDK's client does not speak the tasks extension yet: the requests are written here.
    const agent = await newAgent('Tasks 2026')
    const created = await rpc(
      apiKey,
      'tools/call',
      {
        name: 'send_message',
        arguments: { agent, text: 'Hello' },
      },
      MODERN,
    )
    expect(created.result).toMatchObject({ resultType: 'task', status: 'working' })
    const id = created.result?.taskId
    const got = await until(
      () => rpc(apiKey, 'tasks/get', { taskId: id }, MODERN),
      (r) => r.result?.status === 'completed',
    )
    expect(got.result).toMatchObject({
      resultType: 'complete',
      taskId: id,
      result: { content: [{ type: 'text', text: 'Done, Ada.' }] },
    })
  })

  test('refuses a task of another person or one it never gave', async () => {
    const forged = taskId({ agentId: 'someone-elses', after: 0, createdAt: 'x' })
    expect((await rpc(apiKey, 'tasks/get', { taskId: forged })).error).toBeDefined()
    expect((await rpc(apiKey, 'tasks/get', { taskId: 'not a task' })).error).toBeDefined()
  })

  test('is reached with an access token of the OAuth 2.1 flow', async () => {
    const { accessToken } = await signInProgram()
    const client = await connect(accessToken)
    expect((await client.listTools()).tools.length).toBe(4)
    await client.close()
  })
})

describe('the programs connected to Wica', () => {
  test('are listed for the person, and one disconnected stops at once', async () => {
    const { clientId, accessToken } = await signInProgram('Notebook sync')
    const program = `client:${clientId}`
    await allows(program, 'send_to_conversation')
    const listed = async () =>
      ((await (await asPerson('/api/settings/programs')).json()) as { programs: unknown[] })
        .programs
    // Other tests of this file connected programs too, so this one looks for its own.
    const before = await listed()
    expect(before).toContainEqual({
      program,
      name: 'Notebook sync',
      way: 'signed-in',
      rights: ['agents'],
    })
    expect(before).toContainEqual(
      expect.objectContaining({ name: 'MCP test', way: 'key', rights: ['agents'] }),
    )
    const removed = await asPerson(`/api/settings/programs/${encodeURIComponent(program)}`, {
      method: 'DELETE',
    })
    expect(removed.status).toBeLessThan(300)
    expect(await listed()).toEqual(
      before.filter((it) => (it as { program: string }).program !== program),
    )
    expect(
      await connect(accessToken).then(
        () => 'connected',
        () => 'refused',
      ),
    ).toBe('refused')
    // Its permissions went with it.
    const left = (await (await asPerson(permissionsOf(program))).json()) as {
      permissions: { answer: string | null }[]
    }
    expect(left.permissions.filter(({ answer }) => answer !== null)).toEqual([])
  })
})

/** Signs a program in with the OAuth 2.1 flow, as the person who approves it. */
async function signInProgram(name?: string) {
  const registered = await fetch(`${wica.url}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...(name === undefined ? {} : { client_name: name }),
      redirect_uris: ['http://127.0.0.1:9/callback'],
      token_endpoint_auth_method: 'none',
    }),
  })
  const { client_id } = (await registered.json()) as { client_id: string }
  const verifier = 'a-verifier-long-enough-for-pkce-0123456789abcdef'
  const challenge = new Bun.CryptoHasher('sha256').update(verifier).digest('base64url')
  const authorize = await fetch(
    `${wica.url}/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: 'http://127.0.0.1:9/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope: 'agents',
    })}`,
    { redirect: 'manual' },
  )
  const request = new URL(authorize.headers.get('location') ?? '', wica.url).searchParams.get(
    'request',
  )
  const decided = await asPerson(`/oauth/requests/${request}`, {
    method: 'POST',
    body: JSON.stringify({ approve: true }),
  })
  const redirect = new URL(((await decided.json()) as { redirect: string }).redirect)
  const token = await fetch(`${wica.url}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: redirect.searchParams.get('code') ?? '',
      code_verifier: verifier,
      client_id,
      redirect_uri: 'http://127.0.0.1:9/callback',
    }),
  })
  const { access_token } = (await token.json()) as { access_token: string }
  return { clientId: client_id, accessToken: access_token }
}

describe('a task', () => {
  test('names its agent and place, and nothing else', () => {
    const ref = { agentId: 'a/1', after: 3, createdAt: '2026-12-05T10:00:00.000Z' }
    expect(readTaskId(taskId(ref))).toEqual(ref)
    expect(readTaskId('e30')).toBeNull()
  })

  test('works until a message from the person is answered', () => {
    const meta = { wake: { kind: 'person' } }
    const message = { id: 'm', kind: 'message', parts: [{ type: 'text', text: 'Hi' }], meta }
    expect(answerState([], 0).status).toBe('working')
    expect(answerState([message] as never, 0).status).toBe('working')
    const answered = [message, { id: 't', kind: 'text', text: 'Hello' }]
    expect(answerState(answered as never, 0)).toEqual({ status: 'completed', answer: 'Hello' })
    expect(answerState([...answered, { id: 'i', kind: 'interrupted' }] as never, 0).status).toBe(
      'cancelled',
    )
    expect(
      answerState([message, { id: 'f', kind: 'model_failed', error: 'quota' }] as never, 0),
    ).toEqual({ status: 'failed', error: 'quota' })
  })
})
