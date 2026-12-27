// The pages Wica did not write (ADR 0059), through the whole server: an agent's call to a Connector
// tool brings a page, the person's interface reads it with only the addresses Wica lets it reach,
// and what the page asks goes through the agent's rules to the account that brought it, and to no
// other. The servers are a fake reached only through Wica's `fetch`.

import { expect, test } from 'bun:test'
import { callTool, reply, type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import type { Item } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { upgradeWebSocket } from 'hono/bun'
import { sql } from 'drizzle-orm'
import { CONNECTOR_TOOL_META } from '../../src/connectors/tools.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { databases } from '../storage.ts'
import { appsServers, CALENDAR_URL, MAIL_URL, PAGE_HTML, PRIVATE_TITLE } from './apps-server.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

const now = () => new Date()

async function setUp(script: Script) {
  const { db, close } = await databases.sqlite()
  const servers = appsServers()
  const ports = sqlitePorts(db)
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
    connectors: { fetch: servers.fetch },
    interfaceAddress: 'https://wica.test/space',
    newId: () => `id-${++ids}`,
    background: (work) => {
      const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })

  /** A person signed in to the interface, with `rules` on their agents' tool calls. */
  async function person(personId: string, rules: PermissionRule[]) {
    await ports.auth.people.create({ id: personId, name: personId, at: new Date() })
    const session = await signedIn(ports.auth, personId)
    await wica.agents.setPermissionRules(personId, rules)
    return async (method: string, path: string, body?: unknown) => {
      const response = await wica.app.request(path, {
        method,
        headers: { ...session, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return {
        status: response.status,
        body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>),
      }
    }
  }

  const settle = async () => {
    while (pending.size > 0) await Promise.all(pending)
  }

  /** An agent of `personId` with both Connectors, after it called the calendar's page tool. */
  async function agentWithPage(personId: string, api: Awaited<ReturnType<typeof person>>) {
    for (const [name, url] of [
      ['calendar', CALENDAR_URL],
      ['mail', MAIL_URL],
    ] as const)
      expect((await api('POST', '/api/connectors', { name, url })).status).toBe(201)
    const connectors = (db.all(sql`select id from connectors`) as { id: string }[]).map(
      (row) => row.id,
    )
    const agent = await wica.agents.create(personId, { name: 'Diary', connectors })
    if (!agent.ok) throw new Error('no agent')
    await wica.agents.send(personId, agent.value.id, [{ type: 'text', text: 'My week?' }])
    await settle()
    return agent.value.id
  }

  /** The items of a conversation as the person's interface reads them. */
  const journal = async (agentId: string): Promise<readonly Item[]> => {
    const session = await signedIn(ports.auth, 'ada')
    const response = await wica.app.request(`/api/streams/conversation:${agentId}`, {
      headers: session,
    })
    const read = (await response.json()) as {
      entries: { value: { seq: number; item: Item } }[]
    }
    return read.entries
      .map(({ value }) => value)
      .toSorted((a, b) => a.seq - b.seq)
      .map(({ item }) => item)
  }

  return { wica, servers, model, person, agentWithPage, settle, journal, close }
}

/** A model that shows the week, then answers. */
const showsWeek: Script = (request) =>
  request.view.at(-1)?.kind === 'message'
    ? callTool('week', 'calendar__show_week', { week: 1 })
    : reply('Here is your week.')

/** The person's rules: the calendar's page tool passes, the rest of the Connectors waits. */
const weekOnly: PermissionRule[] = [{ name: 'week', tool: 'calendar__show_week', answer: 'allow' }]
const everyConnector: PermissionRule[] = [
  { name: 'connectors', meta: CONNECTOR_TOOL_META, answer: 'allow' },
]

const addEvent = {
  request: { method: 'tools/call', params: { name: 'add_event', arguments: { title: 'Swim' } } },
}

test("a Connector's page comes with its call, and reaches only the addresses that are neither Wica's nor on a local network", async () => {
  const t = await setUp(showsWeek)
  const ada = await t.person('ada', weekOnly)
  const agent = await t.agentWithPage('ada', ada)

  // The call keeps what its page needs, with the account that brought it; the model read its text.
  const result = (await t.journal(agent)).find(
    (item) => item.kind === 'tool_result' && item.callId === 'week',
  )
  expect(result?.kind === 'tool_result' && result.display).toMatchObject({
    type: 'mcp_app',
    resourceUri: 'ui://calendar/week.html',
    account: expect.any(String),
  })
  expect(JSON.stringify(t.model.requests[1]?.view)).toContain('One event this week.')
  expect(JSON.stringify(t.model.requests[1]?.view)).not.toContain(PRIVATE_TITLE)

  const read = await ada('GET', `/api/conversations/${agent}/pages/week`)
  expect(read.status).toBe(200)
  const page = read.body?.['page'] as Record<string, unknown>
  expect(page['html']).toBe(PAGE_HTML)
  expect(page['by']).toBe('calendar')
  expect(page['csp']).toEqual({
    connectDomains: ['https://api.calendar.test'],
    resourceDomains: ['https://cdn.calendar.test'],
    frameDomains: [],
    baseUriDomains: [],
  })
  const refused = page['refused'] as { address: string; reason: string }[]
  expect(Object.fromEntries(refused.map(({ address, reason }) => [address, reason]))).toEqual({
    'https://wica.test': 'wica',
    'https://*.wica.test': 'wica',
    'https://192.168.1.4': 'local',
    'https://printer.local': 'local',
    // The test's requests reach Wica at localhost, so this one is Wica's own before it is local.
    'https://localhost:8443': 'wica',
    'https://frames.calendar.test': 'frame',
  })

  // Another person cannot read it.
  const bob = await t.person('bob', weekOnly)
  expect((await bob('GET', `/api/conversations/${agent}/pages/week`)).status).toBe(404)
  await t.wica.close()
  await t.close()
})

test("a page's call that the agent's rules leave to the person waits for the person's agreement", async () => {
  const t = await setUp(showsWeek)
  const ada = await t.person('ada', weekOnly)
  const agent = await t.agentWithPage('ada', ada)
  const path = `/api/conversations/${agent}/pages/week/requests`

  const asked = await ada('POST', path, addEvent)
  expect(asked.body).toEqual({
    ask: { tool: 'calendar__add_event', input: { title: 'Swim' } },
  })
  expect(t.servers.calls('calendar')).toEqual(['show_week'])

  const agreed = await ada('POST', path, { ...addEvent, agreed: true })
  expect(agreed.body).toEqual({
    result: { content: [{ type: 'text', text: 'Added Swim.' }] },
  })
  expect(t.servers.calls('calendar')).toEqual(['show_week', 'add_event'])
  await t.wica.close()
  await t.close()
})

test("a page's call follows the agent's rules: allowed, it runs at once; refused, nobody can agree to it", async () => {
  const t = await setUp(showsWeek)
  const ada = await t.person('ada', [
    ...weekOnly,
    { name: 'no adding', tool: 'calendar__add_event', answer: 'deny', reason: 'Not this week.' },
  ])
  const agent = await t.agentWithPage('ada', ada)
  const path = `/api/conversations/${agent}/pages/week/requests`
  for (const agreed of [false, true])
    expect((await ada('POST', path, { ...addEvent, agreed })).body).toEqual({
      refused: 'Not this week.',
    })
  expect(t.servers.calls('calendar')).toEqual(['show_week'])

  await t.wica.agents.setPermissionRules('ada', everyConnector)
  expect((await ada('POST', path, addEvent)).body).toEqual({
    result: { content: [{ type: 'text', text: 'Added Swim.' }] },
  })
  await t.wica.close()
  await t.close()
})

test('a page reaches only the account that brought it, and only the tools its server offers to pages', async () => {
  const t = await setUp(showsWeek)
  // Every Connector tool passes, and the person agrees: what is refused is refused by where it goes.
  const ada = await t.person('ada', everyConnector)
  const agent = await t.agentWithPage('ada', ada)
  const path = `/api/conversations/${agent}/pages/week/requests`
  const ask = (name: string) =>
    ada('POST', path, { request: { method: 'tools/call', params: { name } }, agreed: true })

  for (const name of ['send', 'mail__send', 'clear_week', 'calendar__show_week'])
    expect((await ask(name)).body).toEqual({
      failure: expect.objectContaining({ _tag: 'NotOfferedToPages' }),
    })
  // The mail server was never reached by the page, and the calendar ran no other tool.
  expect(t.servers.calls('mail')).toEqual([])
  expect(t.servers.calls('calendar')).toEqual(['show_week'])

  // A call that brought no page of a Connector names no server at all.
  expect(
    (await ada('POST', `/api/conversations/${agent}/pages/nothing/requests`, addEvent)).status,
  ).toBe(400)
  await t.wica.close()
  await t.close()
})

test('a page never asks the person about a tool its server does not offer to pages', async () => {
  const t = await setUp(showsWeek)
  // The rules leave every other call to the person, so only the offer can refuse it first.
  const ada = await t.person('ada', weekOnly)
  const agent = await t.agentWithPage('ada', ada)
  const path = `/api/conversations/${agent}/pages/week/requests`
  const asked = await ada('POST', path, {
    request: { method: 'tools/call', params: { name: 'clear_week' } },
  })
  expect(asked.body).toEqual({
    failure: expect.objectContaining({ _tag: 'NotOfferedToPages', tool: 'clear_week' }),
  })
  expect(t.servers.calls('calendar')).toEqual(['show_week'])
  await t.wica.close()
  await t.close()
})

test('a page sends its Wicamarade a message, which reaches it as words of the page, not of the person', async () => {
  const t = await setUp(showsWeek)
  const ada = await t.person('ada', weekOnly)
  const agent = await t.agentWithPage('ada', ada)
  const path = `/api/conversations/${agent}/pages/week/messages`
  expect((await ada('POST', path, { text: 'The week is fine.', id: 'm1' })).status).toBe(204)
  // Sent again under the same id, it reaches the agent once.
  expect((await ada('POST', path, { text: 'The week is fine.', id: 'm1' })).status).toBe(204)
  await t.settle()
  const from = (await t.journal(agent)).filter(
    (item) => item.kind === 'context' && JSON.stringify(item.parts).includes('The week is fine.'),
  )
  expect(from).toHaveLength(1)
  expect(from[0]).toMatchObject({
    kind: 'context',
    trust: 'untrusted',
    meta: { wake: { kind: 'page', callId: 'week' } },
  })
  expect(JSON.stringify(t.model.requests.at(-1)?.view)).toContain('The week is fine.')

  // No page came with another call, so nothing is sent for it.
  expect(
    (
      await ada('POST', `/api/conversations/${agent}/pages/nothing/messages`, {
        text: 'Hi',
        id: 'm2',
      })
    ).status,
  ).toBe(400)
  await t.wica.close()
  await t.close()
})

test('an agent shows a page it wrote with a text, and gives it new data', async () => {
  const html = '<!doctype html><p>Tick what is done</p>'
  const t = await setUp((request) => {
    const last = request.view.at(-1)
    if (last?.kind === 'message')
      return callTool('shown', 'show_page', { html, text: 'A list to tick.', data: { done: [] } })
    if (last?.kind === 'tool_result' && last.callId === 'shown')
      return callTool('again', 'update_page', { page: 'shown', data: { done: ['bread'] } })
    return reply('There it is.')
  })
  const ada = await t.person('ada', [])
  const agent = await t.wica.agents.create('ada', { name: 'Lists' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'My list?' }])
  await t.settle()
  const results = (await t.journal(agent.value.id)).filter((item) => item.kind === 'tool_result')
  expect(results.map((item) => item.kind === 'tool_result' && [item.output, item.display])).toEqual(
    [
      [
        [{ type: 'text', text: 'A list to tick.' }],
        { type: 'wica_page', html, data: { done: [] } },
      ],
      [
        [{ type: 'text', text: 'The page has its new data.' }],
        { type: 'wica_page_data', page: 'shown', data: { done: ['bread'] } },
      ],
    ],
  )
  // Its message reaches it as the page's.
  const sent = await ada('POST', `/api/conversations/${agent.value.id}/pages/shown/messages`, {
    text: 'Bread is done.',
    id: 'm1',
  })
  expect(sent.status).toBe(204)
  await t.wica.close()
  await t.close()
})
