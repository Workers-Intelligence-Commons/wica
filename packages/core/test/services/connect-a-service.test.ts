// "Connect Notion", from a sentence to the end (ADR 0056), through the whole server: the agent finds
// the tool, the person agrees, presses the button that signs them in, comes back to the
// conversation, and the agent goes on by itself. The settings page reaches the same service.

import { describe, expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply, type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { type FakeServerOptions, fakeConnectorServer } from '../connectors/fake-server.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { databases } from '../storage.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

const now = () => new Date()
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
const NOTION = 'https://mcp.notion.com'
const INPUT = { catalogId: 'notion' }

/** What the model read as the result of its last call, as text. */
const lastResult = (request: ModelRequest): string => {
  const item = request.view.at(-1)
  return item?.kind === 'tool_result' ? JSON.stringify(item.output) : ''
}

async function setUp(
  script: Script,
  options: FakeServerOptions = { auth: 'oauth', origin: NOTION },
) {
  const { db, close } = await databases.sqlite()
  const server = fakeConnectorServer(options)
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
  await ports.auth.people.create({ id: 'ada', name: 'Ada', at: now() })
  const session = await signedIn(ports.auth, 'ada')
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await wica.app.request(path, {
      method,
      headers: { ...session, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()
    return {
      status: response.status,
      location: response.headers.get('location'),
      body: text === '' ? null : (JSON.parse(text) as Record<string, any>),
    }
  }
  return {
    api,
    server,
    model,
    ports,
    wica,
    async settle() {
      while (pending.size > 0) await Promise.all(pending)
    },
    close,
  }
}

type World = Awaited<ReturnType<typeof setUp>>

/** Starts a conversation with the sentence, and waits for the agent to stop. */
async function say(t: World, text: string): Promise<string> {
  const started = await t.api('POST', '/api/conversations', {})
  const id = started.body?.id as string
  const sent = await t.api('POST', `/api/conversations/${id}/messages`, {
    parts: [{ type: 'text', text }],
  })
  expect(sent.status).toBeLessThan(300)
  await t.settle()
  return id
}

const waiting = async (t: World) => {
  const found = await t.ports.calls.waiting('ada')
  if (!found.ok) throw new Error('the calls could not be read')
  return found.value
}

const connecting: Script = (request) => {
  const last = request.view.at(-1)
  if (last?.kind === 'message')
    return callTool('find', 'find_wica_tools', { query: 'connect a service' })
  if (last?.kind === 'tool_result' && last.callId === 'find')
    return callTool('connect', 'use_wica_tool', { tool: 'connect_service', input: INPUT })
  return reply('It is connected.')
}

/** The person's Connectors, as the settings page shows them. */
const connectors = async (t: World): Promise<readonly any[]> => {
  const { body } = await t.api('GET', '/api/connectors')
  return body?.connectors ?? []
}

const agree = async (t: World, id: string) => {
  const agreed = await t.api('POST', `/api/conversations/${id}/decisions`, {
    callId: 'connect',
    decision: { answer: 'allow' },
  })
  expect(agreed.status).toBeLessThan(300)
  await t.settle()
}

/** The person signs in from the button, and the service's page sends their browser back. */
const finishSignIn = async (t: World) => {
  const [connector] = await connectors(t)
  const started = await t.api(
    'POST',
    `/api/connectors/${connector.id}/accounts/${connector.accounts[0].id}/sign-in`,
  )
  const back = new URL(await t.server.approve(started.body?.url as string))
  await t.api('GET', `${back.pathname}${back.search}`)
  await t.settle()
}

test('a sentence connects a service, and the agent goes on once the person is back', async () => {
  const t = await setUp(connecting)
  const id = await say(t, 'connect Notion')
  expect(lastResult(t.model.requests.at(-1)!)).toContain('connect_service')

  // Nothing is added before the person agrees.
  expect((await t.api('GET', '/api/connectors')).body?.connectors).toEqual([])
  expect(await waiting(t)).toMatchObject([
    { caller: `agent:${id}`, service: 'connect_service', wait: { for: 'agreement' } },
  ])
  await agree(t, id)

  // It is added, and waits for the person to sign in, which the agent cannot do.
  const [connector] = await connectors(t)
  const account = connector.accounts[0]
  expect(connector).toMatchObject({ name: 'notion', accounts: [{ status: 'sign-in' }] })
  expect(await waiting(t)).toMatchObject([
    { wait: { for: 'sign-in', connector: connector.id, account: account.id, name: 'Notion' } },
  ])
  const asked = t.model.requests.length

  // The button, then the service's page, which sends the browser back to the conversation.
  const started = await t.api(
    'POST',
    `/api/connectors/${connector.id}/accounts/${account.id}/sign-in`,
  )
  const back = new URL(await t.server.approve(started.body?.url as string))
  const finished = await t.api('GET', `${back.pathname}${back.search}`)
  expect(finished).toMatchObject({ status: 303, location: `/ada/c/${id}` })
  await t.settle()

  // The agent went on with the result, with no message from the person.
  expect(await waiting(t)).toEqual([])
  expect(t.model.requests).toHaveLength(asked + 1)
  expect(lastResult(t.model.requests.at(-1)!)).toContain(connector.id)
  expect((await t.api('GET', '/api/connectors')).body?.connectors).toMatchObject([
    { id: connector.id, accounts: [{ status: 'ready', auth: 'oauth' }] },
  ])
  await t.close()
})

test('a person who does not sign in says so, and the agent goes on without', async () => {
  const t = await setUp(connecting)
  const id = await say(t, 'connect Notion')
  await agree(t, id)
  const refused = await t.api('POST', '/api/requests', {
    caller: `agent:${id}`,
    callId: 'connect',
    decision: { answer: 'deny', reason: 'Not today.' },
  })
  expect(refused.status).toBe(204)
  await t.settle()
  expect(lastResult(t.model.requests.at(-1)!)).toContain('Not today.')
  expect(await waiting(t)).toEqual([])
  await t.close()
})

test('the settings page connects through the same service, with no agreement to give', async () => {
  const t = await setUp(connecting)
  const added = await t.api('POST', '/api/connectors', INPUT)
  expect(added).toMatchObject({ status: 201, body: { name: 'notion' } })
  expect(await waiting(t)).toEqual([])
  const account = added.body?.accounts[0].id
  const started = await t.api(
    'POST',
    `/api/connectors/${added.body?.id}/accounts/${account}/sign-in`,
  )
  const back = new URL(await t.server.approve(started.body?.url as string))
  const finished = await t.api('GET', `${back.pathname}${back.search}`)
  expect(finished.location).toBe(`/settings/connectors?connected=${added.body?.id}`)
  await t.close()
})

test('the agreement is kept by Wica: a decision written in the conversation alone runs nothing', async () => {
  const t = await setUp(connecting)
  const id = await say(t, 'connect Notion')
  // The harness is told the person agreed, but Wica's own record still waits.
  await t.wica.agents.decide('ada', id, 'connect', { answer: 'allow' })
  await t.settle()
  expect((await t.api('GET', '/api/connectors')).body?.connectors).toEqual([])
  expect(await waiting(t)).toHaveLength(1)
  await t.close()
})

const limited = async (t: World, name: string) => {
  const made = await t.api('POST', '/api/agents', { name })
  const id = made.body?.id as string
  expect((await t.api('PUT', `/api/agents/${id}/grants`, { connectors: [] })).status).toBe(200)
  return id
}
const asked = async (t: World, id: string) => {
  await t.api('POST', `/api/conversations/${id}/messages`, {
    parts: [{ type: 'text', text: 'connect Notion' }],
  })
  await t.settle()
  return (await waiting(t))[0]?.wait
}
const given = async (t: World, id: string) =>
  (await t.api('GET', `/api/agents/${id}`)).body?.connectors

describe('an agent that may use some services only', () => {
  test('gets the one it connects in the same answer, and no other agent does', async () => {
    const t = await setUp(connecting)
    const id = await limited(t, 'Vie perso')
    const other = await limited(t, 'Travail')
    const wait = await asked(t, id)
    expect(wait).toMatchObject({ for: 'agreement' })
    const words = (wait as { joint?: { both: string; alone: string } }).joint
    expect(words?.both).toEndWith('and give it to “Vie perso”')
    await t.api('POST', `/api/conversations/${id}/decisions`, {
      callId: 'connect',
      decision: { answer: 'allow', joint: true },
    })
    await t.settle()
    await finishSignIn(t)
    const [connector] = await connectors(t)
    expect(await given(t, id)).toEqual([connector.id])
    expect(await given(t, other)).toEqual([])
    await t.close()
  })

  test('does not get it when the person accepts the connection alone', async () => {
    const t = await setUp(connecting)
    const id = await limited(t, 'Vie perso')
    await asked(t, id)
    await agree(t, id)
    await finishSignIn(t)
    expect(await connectors(t)).toHaveLength(1)
    expect(await given(t, id)).toEqual([])
    await t.close()
  })
})
