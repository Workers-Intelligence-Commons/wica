// The published client against a real hub in single-person mode (ADR 0008): a change to the API
// that the client does not follow fails here.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import {
  createHubClient,
  type HubClient,
  type ItemRow,
} from '@workers-intelligence-commons/wica-hub-client'
import { type RunningHub, startSinglePersonHub } from './fixtures/hub.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

/** Waits until `check` holds, looking every few milliseconds. */
async function until(check: () => boolean, ms = 3000) {
  const end = performance.now() + ms
  while (!check()) {
    if (performance.now() > end) throw new Error('timed out')
    await Bun.sleep(5)
  }
}

const textOf = (row: ItemRow) => {
  const { item } = row
  if (item.kind === 'text') return `assistant: ${item.text}`
  if (item.kind === 'message')
    return `person: ${item.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}`
  return null
}

let hub: RunningHub
let client: HubClient

beforeAll(async () => {
  hub = await startSinglePersonHub(
    (request) => {
      const last = request.view.at(-1)
      const said = last && 'parts' in last ? last.parts.map((p) => ('text' in p ? p.text : '')) : []
      return reply(`You said: ${said.join('')}`)
    },
    { secrets: true },
  )
  const cookie = await hub.launch()
  client = createHubClient({
    url: hub.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
    webSocket: (url) => new WebSocket(url, { headers: { cookie } } as never),
    follower: { heartbeatMs: 200 },
  })
})

afterAll(async () => {
  await hub.settle()
  await hub.stop()
})

describe('the client against a single-person hub', () => {
  test('acts as the single person', async () => {
    expect(value(await client.session())).toEqual({
      kind: 'person',
      personId: 'local',
      name: 'Ada',
    })
  })

  test('creates an agent, which the agents collection shows live', async () => {
    const agents = client.agents('local')
    await agents.preload()
    const created = value(await client.createAgent({ name: 'Paperwork' }))
    expect(created).toMatchObject({ name: 'Paperwork', kind: 'agent', stopped: false })
    await until(() => agents.has(created.id))
    expect(agents.get(created.id)).toMatchObject({ id: created.id, name: 'Paperwork' })

    const renamed = value(await client.updateAgent(created.id, { name: 'Taxes', stopped: true }))
    expect(renamed).toMatchObject({ name: 'Taxes', stopped: true })
    await until(() => agents.get(created.id)?.name === 'Taxes')
    value(await client.updateAgent(created.id, { stopped: false }))
    expect(value(await client.listAgents()).agents.map((a) => a.id)).toContain(created.id)
  })

  test('sends a message and follows the conversation as the agent answers', async () => {
    const agent = value(await client.createAgent({ name: 'Echo' }))
    const conversation = client.conversation(agent.id)
    await conversation.preload()
    value(await client.send(agent.id, { parts: [{ type: 'text', text: 'Hello' }] }))
    const said = () =>
      conversation.toArray
        .toSorted((a, b) => a.seq - b.seq)
        .map(textOf)
        .filter((t) => t !== null)
    await until(() => said().length === 2)
    expect(said()).toEqual(['person: Hello', 'assistant: You said: Hello'])
    expect(client.conversationStream(agent.id).status()).toBe('live')

    // The same conversation, read over HTTP from a position.
    const all = value(await client.read(`conversation:${agent.id}`, null))
    expect(all.kind).toBe('reload')
    const later = value(await client.read(`conversation:${agent.id}`, all.head))
    expect(later).toEqual({ kind: 'changes', head: all.head, changes: [] })
  })

  test('sets timers, memory and settings', async () => {
    const agent = value(await client.createAgent({ name: 'Reminders' }))
    const timer = value(await client.setTimer(agent.id, { note: 'Check the mail', inMinutes: 60 }))
    expect(timer).toMatchObject({ note: 'Check the mail', setBy: 'person', everyMs: null })
    expect(value(await client.timers(agent.id)).timers.map((t) => t.id)).toEqual([timer.id])
    expect(value(await client.cancelTimer(agent.id, timer.id))).toEqual({ cancelled: true })

    value(await client.setMemory(agent.id, 'Ada prefers mornings.'))
    expect(value(await client.memory(agent.id))).toEqual({ text: 'Ada prefers mornings.' })

    const settings = {
      targets: [
        { channel: 'email' as const, address: 'ada@example.org', minimum: 'high' as const },
      ],
      quietHours: null,
    }
    value(await client.setNotificationSettings(settings))
    expect(value(await client.notificationSettings())).toEqual(settings)
    value(await client.setPermissionRules([{ tool: 'notion__*', answer: 'allow' }]))
    expect(value(await client.permissionRules()).rules).toEqual([
      { tool: 'notion__*', answer: 'allow' },
    ])

    const hook = value(await client.newWebhook(agent.id))
    expect(hook.url).toBe(`${hub.url}/agents/hooks/${hook.token}`)
  })

  test('starts, finds and promotes a loose thread, which the agents collection never lists', async () => {
    const thread = value(await client.startThread('Weekend train times'))
    expect(thread.kind).toBe('thread')
    expect(value(await client.searchThreads('train')).threads.map((t) => t.id)).toEqual([thread.id])
    const promoted = value(await client.promoteThread(thread.id, { name: 'Travel' }))
    expect(promoted).toMatchObject({ kind: 'agent', name: 'Travel' })
    expect(client.agents('local').has(thread.id)).toBe(false)
  })

  test('tells refusals apart by their tag', async () => {
    expect(await client.agent('nobody')).toEqual({
      ok: false,
      failure: { _tag: 'UnknownAgent' },
    })
    const agent = value(await client.createAgent({ name: 'Strict' }))
    expect(await client.send(agent.id, { parts: [] })).toEqual({
      ok: false,
      failure: { _tag: 'InvalidRequest' },
    })
    const thread = value(await client.startThread('A thread'))
    expect((await client.timers(thread.id)).ok).toBe(false)
    expect(await client.timers(thread.id)).toEqual({ ok: false, failure: { _tag: 'NotAnAgent' } })
    expect(await client.read('index:someone-else', null)).toEqual({
      ok: false,
      failure: { _tag: 'Forbidden' },
    })
    const stranger = createHubClient({ url: hub.url })
    expect(await stranger.listAgents()).toEqual({
      ok: false,
      failure: { _tag: 'Unauthenticated' },
    })
    const offline = createHubClient({ url: 'http://127.0.0.1:1' })
    const failed = await offline.listAgents()
    expect(failed.ok ? null : failed.failure._tag).toBe('NetworkFailed')
  })

  test('writes secrets and lists them without their values', async () => {
    const written = value(await client.writeSecret('model:anthropic', 'sk-ant-do-not-show'))
    expect(written).toMatchObject({ name: 'model:anthropic', kind: 'key' })
    const listed = value(await client.secrets())
    expect(listed.secrets.map((s) => s.name)).toEqual(['model:anthropic'])
    // ADR 0013: no browser receives the value of a secret.
    expect(JSON.stringify(listed)).not.toContain('sk-ant-do-not-show')
    expect(JSON.stringify(written)).not.toContain('sk-ant-do-not-show')
    value(await client.removeSecret('model:anthropic'))
    expect(value(await client.secrets()).secrets).toEqual([])
    expect(await client.writeSecret('model:anthropic', '   ')).toEqual({
      ok: false,
      failure: { _tag: 'InvalidRequest' },
    })
  })

  test('shows no contributor setting on a self-hosted hub', async () => {
    expect(value(await client.contributor())).toEqual({ shown: false })
    expect(await client.setContributor({ on: false })).toEqual({
      ok: false,
      failure: { _tag: 'NotOffered' },
    })
  })
})

describe('the client against the official instance', () => {
  const contribution = { id: 'contributor', version: '2', title: 'Contribute', body: 'CC0.' }
  let official: RunningHub
  let person: HubClient

  beforeAll(async () => {
    official = await startSinglePersonHub(() => reply('ok'), {
      instance: { kind: 'official', texts: [], contribution },
    })
    const cookie = await official.launch()
    person = createHubClient({
      url: official.url,
      fetch: (request) => {
        request.headers.set('cookie', cookie)
        return fetch(request)
      },
    })
  })

  afterAll(async () => {
    await official.stop()
  })

  test('turns contributing on with the text read, and off again', async () => {
    expect(value(await person.contributor())).toEqual({
      shown: true,
      on: false,
      text: contribution,
    })
    expect(await person.setContributor({ on: true, version: '1' })).toEqual({
      ok: false,
      failure: { _tag: 'OutdatedVersion', reason: 'The contributor text changed: read it again.' },
    })
    value(await person.setContributor({ on: true, version: '2' }))
    expect(value(await person.contributor())).toMatchObject({ shown: true, on: true })
    value(await person.setContributor({ on: false }))
    expect(value(await person.contributor())).toMatchObject({ shown: true, on: false })
  })

  test('offers no secrets on a hub without a master key', async () => {
    expect(await person.secrets()).toEqual({ ok: false, failure: { _tag: 'NotOffered' } })
  })
})
