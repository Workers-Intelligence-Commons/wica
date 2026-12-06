// The hub as every platform assembles it: the quotas go around each agent's model, so a capped
// agent stops calling its model once its budget is spent (ADR 0005).

import { expect, test } from 'bun:test'
import { callTool, reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { fauxAssistantMessage, fauxProvider, fauxText } from '@earendil-works/pi-ai'
import { agents } from '../src/agents/adapters/sqlite/schema.ts'
import { assembleHub, tasksGoneNotices } from '../src/platform/assemble.ts'
import { createSecrets, environmentMasterKey } from '../src/platform/secrets.ts'
import { inProcessWake } from '../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import { databases } from './storage.ts'
import { toolsFromPromise } from '@workers-intelligence-commons/harness'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'

const MILLION = 1_000_000

async function assembled(
  quotas: 'none' | 'caps',
  extra: Partial<Parameters<typeof assembleHub>[0]> = {},
) {
  const { db, close } = await databases.sqlite()
  const wake = inProcessWake()
  let calls = 0
  const pending = new Set<Promise<unknown>>()
  // Each answer reports a million input tokens, which cost 1 at the prices below.
  const model = scriptedModel(
    () => {
      calls++
      return reply('Done.')
    },
    { usage: () => ({ input: MILLION, output: 0, cacheRead: 0, cacheWrite: 0 }) },
  )
  const ports = sqlitePorts(db)
  const hub = assembleHub({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    defaultModel: model,
    quotas:
      quotas === 'none'
        ? { kind: 'none' }
        : {
            kind: 'caps',
            dailyWakes: 100,
            prices: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 },
          },
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
    ...extra,
  })
  return {
    agents: hub.agents,
    ports,
    model,
    calls: () => calls,
    settle: async () => {
      while (pending.size > 0) await Promise.all(pending)
    },
    close,
  }
}

const say = (text: string) => [{ type: 'text' as const, text }]

test('an agent whose budget is spent calls its model no more', async () => {
  const hub = await assembled('caps')
  const created = await hub.agents.create('ada', { name: 'Spender' })
  if (!created.ok) throw new Error('no agent')
  const id = created.value.id
  expect(await hub.agents.setBudget('ada', id, { kind: 'amount', amount: 1 })).toEqual({
    ok: true,
    value: undefined,
  })
  await hub.agents.send('ada', id, say('First.'))
  await hub.settle()
  expect(hub.calls()).toBe(1)
  await hub.agents.send('ada', id, say('Second.'))
  await hub.settle()
  expect(hub.calls()).toBe(1)
  await hub.close()
})

test('a single-person hub counts nothing', async () => {
  const hub = await assembled('none')
  const created = await hub.agents.create('ada', { name: 'Spender' })
  if (!created.ok) throw new Error('no agent')
  const id = created.value.id
  await hub.agents.setBudget('ada', id, { kind: 'amount', amount: 1 })
  await hub.agents.send('ada', id, say('First.'))
  await hub.settle()
  await hub.agents.send('ada', id, say('Second.'))
  await hub.settle()
  expect(hub.calls()).toBe(2)
  await hub.close()
})

/** pi-ai's faux provider, which records the key each call was given. */
function recordingProvider() {
  const handle = fauxProvider()
  handle.setResponses(
    Array.from({ length: 3 }, () => fauxAssistantMessage([fauxText('From the provider.')])),
  )
  const keys: (string | undefined)[] = []
  const model = handle.getModel()
  return {
    keys,
    name: `${model.provider}/${model.id}`,
    secretName: `model:${model.provider}`,
    find: (provider: string, id: string) =>
      provider === model.provider && id === model.id
        ? {
            model,
            provider: {
              streamSimple: ((m, context, options) => {
                keys.push(options?.apiKey)
                return handle.provider.streamSimple(m, context, options)
              }) as typeof handle.provider.streamSimple,
            },
          }
        : null,
  }
}

test("an agent that names a model calls it with its person's key, read at the call", async () => {
  const provider = recordingProvider()
  const { db, close } = await databases.sqlite()
  const secrets = createSecrets({
    store: sqlitePorts(db).secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const hub = await assembled('none', { secrets, findModel: provider.find })
  await secrets.write(
    { owner: { kind: 'person', id: 'ada' }, name: provider.secretName },
    { kind: 'key', key: 'ada-key' },
  )
  const created = await hub.agents.create('ada', { name: 'Own model', model: provider.name })
  if (!created.ok) throw new Error('no agent')
  await hub.agents.send('ada', created.value.id, say('Hello.'))
  await hub.settle()
  expect(provider.keys).toEqual(['ada-key'])
  expect(hub.calls()).toBe(0)
  await hub.close()
  close()
})

test('an agent that spends for an organization stops calling its key once its person leaves', async () => {
  const provider = recordingProvider()
  const { db, close } = await databases.sqlite()
  const secrets = createSecrets({
    store: sqlitePorts(db).secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const hub = await assembled('none', { secrets, findModel: provider.find })
  const { orgs } = hub.ports
  await orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await secrets.write(
    { owner: { kind: 'organization', id: 'acme' }, name: provider.secretName },
    { kind: 'key', key: 'acme-key' },
  )
  const created = await hub.agents.create('bob', {
    name: 'For Acme',
    model: provider.name,
    organizationId: 'acme',
  })
  if (!created.ok) throw new Error('no agent')
  await hub.agents.send('bob', created.value.id, say('Hello.'))
  await hub.settle()
  expect(provider.keys).toEqual(['acme-key'])

  await orgs.setMember('acme', { personId: 'bob', role: 'viewer' })
  await hub.agents.send('bob', created.value.id, say('As a viewer.'))
  await hub.settle()
  await orgs.removeMember('acme', 'bob')
  await hub.agents.send('bob', created.value.id, say('Gone.'))
  await hub.settle()
  expect(provider.keys).toEqual(['acme-key'])
  expect(hub.calls()).toBe(0)
  await hub.close()
  close()
})

test('an agent that names a model the hub does not know calls no model', async () => {
  const provider = recordingProvider()
  const hub = await assembled('none', { findModel: provider.find })
  const created = await hub.agents.create('ada', { name: 'Unknown', model: 'nowhere/none' })
  if (!created.ok) throw new Error('no agent')
  await hub.agents.send('ada', created.value.id, say('Hello.'))
  await hub.settle()
  expect(provider.keys).toEqual([])
  expect(hub.calls()).toBe(0)
  await hub.close()
})

test('a process that ended when its machine restarted wakes its conversation once', async () => {
  const told: unknown[] = []
  const work: Promise<unknown>[] = []
  const notices = tasksGoneNotices(
    async (...args) => {
      told.push(args)
      return { ok: true, value: undefined }
    },
    (w) => void work.push(w),
  )
  notices([
    {
      machineId: 'laptop',
      taskId: 't1',
      conversationId: 'agent1',
      bootId: 'b1',
      createdAt: new Date(),
    },
  ])
  await Promise.all(work)
  expect(told).toEqual([
    [
      'agent1',
      'machines',
      'The process t1 on the machine laptop ended: the machine restarted.',
      'gone:laptop:t1',
    ],
  ])
})

test("a person's agent reaches their machines and Connectors, a guest's thread neither", async () => {
  const connector = toolsFromPromise({
    list: () => [
      {
        name: 'notion__search',
        description: 'Search',
        inputSchema: { type: 'object' },
        modes: ['awaited'],
      },
    ],
    run: async () => ({ type: 'done', output: [] }),
  })
  const hub = await assembled('none', {
    machines: { links: inProcessLinks() },
    toolSources: () => [connector],
  })
  const agent = await hub.agents.create('ada', { name: 'Hands' })
  const thread = await hub.agents.startThread('guest:g1', 'Hi')
  if (!agent.ok || !thread.ok) throw new Error('nothing created')
  await hub.agents.send('ada', agent.value.id, say('Hello.'))
  await hub.agents.send('guest:g1', thread.value.id, say('Hello.'))
  await hub.settle()
  const names = (id: string) =>
    hub.model.requests.find((r) => r.conversationId === id)?.tools.map((t) => t.name) ?? []
  expect(names(agent.value.id)).toEqual(
    expect.arrayContaining(['machines__list_machines', 'notion__search']),
  )
  expect(names(thread.value.id)).toEqual([])
  await hub.close()
})

test('a background call on an offline machine reaches it after the hub restarted, and its outcome wakes the agent', async () => {
  const { db, close } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const t0 = new Date()
  await ports.machines.createPairing({
    id: 'p1',
    code: 'AAAA-BBBB',
    secretHash: 'h',
    name: 'laptop',
    suite: 's',
    publicKey: 'k',
    description: null,
    callback: null,
    createdAt: t0,
    expiresAt: new Date(t0.getTime() + 60_000),
    machineId: null,
  })
  await ports.machines.approvePairing({ code: 'AAAA-BBBB', owner: 'ada', machineId: 'm1', now: t0 })
  const requests: string[] = []
  const model = scriptedModel((request, n) => {
    requests.push(JSON.stringify(request))
    return n === 0
      ? callTool('c1', 'machines__run_command', {
          machine: 'laptop',
          command: 'make',
          background: true,
        })
      : reply('Done.')
  })
  const start = () => {
    const pending = new Set<Promise<unknown>>()
    const links = inProcessLinks()
    const hub = assembleHub({
      ports,
      agentsStorage: sqliteAgentsStorage(db),
      wake: inProcessWake(),
      upgradeWebSocket,
      auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
      now: () => new Date(),
      defaultModel: model,
      quotas: { kind: 'none' },
      machines: { links },
      background: (work) => {
        const tracked = work.finally(() => pending.delete(tracked))
        pending.add(tracked)
      },
    })
    const settle = async () => {
      while (pending.size > 0) await Promise.allSettled(pending)
    }
    return { hub, links, settle }
  }

  const before = start()
  await before.hub.agents.setPermissionRules('ada', [{ tool: 'machines__*', answer: 'allow' }])
  const created = await before.hub.agents.create('ada', { name: 'Builder' })
  if (!created.ok) throw new Error('no agent')
  await before.hub.agents.send('ada', created.value.id, say('Build it.'))
  // The call is kept and the turn ends, then the process stops while the machine is still
  // offline.
  for (let tries = 0; tries < 400; tries++) {
    const kept = await ports.machines.backgroundCalls()
    const [claim] = await db.select({ holder: agents.claimHolder }).from(agents)
    if (kept.ok && kept.value.length === 1 && claim?.holder === null) break
    await Bun.sleep(5)
  }
  expect(await ports.machines.backgroundCalls()).toMatchObject({
    ok: true,
    value: [{ conversationId: created.value.id, tool: 'run_command', sentAt: null }],
  })

  const after = start()
  const received: string[] = []
  after.links.attach({
    machineId: 'm1',
    owner: 'ada',
    async call(tool) {
      received.push(tool)
      return { content: [{ type: 'text', text: 'built' }] }
    },
    pushLocalServers: () => undefined,
    close: () => undefined,
  })
  await after.settle()
  expect(received).toEqual(['run_command'])
  expect(await ports.machines.backgroundCalls()).toEqual({ ok: true, value: [] })
  expect(requests.at(-1)).toContain('built')
  close()
})

test("a machine shared with an organization reaches its members' agents, not its viewers'", async () => {
  const links = inProcessLinks()
  const received: string[] = []
  links.attach({
    machineId: 'm1',
    owner: 'ada',
    async call(_tool, input) {
      received.push(String(input.command))
      return { content: [{ type: 'text', text: 'ran' }] }
    },
    pushLocalServers: () => undefined,
    close: () => undefined,
  })
  // Each message makes the agent run a command on the laptop, named as its person would.
  const outcomes = new Map<string, string>()
  const model = scriptedModel((request) => {
    const last = request.view.at(-1)
    if (last?.kind === 'message')
      return callTool(`c${request.view.length}`, 'machines__run_command', {
        machine: 'laptop',
        command: `echo ${request.conversationId}`,
      })
    if (last !== undefined) outcomes.set(request.conversationId, JSON.stringify(last))
    return reply('Done.')
  })
  const hub = await assembled('none', { machines: { links }, defaultModel: model })
  const { orgs, machines } = hub.ports
  const t0 = new Date()
  await machines.createPairing({
    id: 'p1',
    code: 'AAAA-BBBB',
    secretHash: 'h',
    name: 'laptop',
    suite: 's',
    publicKey: 'k',
    description: null,
    callback: null,
    createdAt: t0,
    expiresAt: new Date(t0.getTime() + 60_000),
    machineId: null,
  })
  await machines.approvePairing({ code: 'AAAA-BBBB', owner: 'ada', machineId: 'm1', now: t0 })
  await orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: t0 })
  await orgs.setMember('acme', { personId: 'ada', role: 'member' })
  await orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await orgs.setMember('acme', { personId: 'carl', role: 'viewer' })
  const run = async (person: string) => {
    await hub.agents.setPermissionRules(person, [{ tool: 'machines__*', answer: 'allow' }])
    const agent = await hub.agents.create(person, { name: 'Hands' })
    if (!agent.ok) throw new Error('no agent')
    await hub.agents.send(person, agent.value.id, say('Run it.'))
    await hub.settle()
    return agent.value.id
  }

  const bobBefore = await run('bob')
  expect(received).toEqual([])
  expect(outcomes.get(bobBefore)).toContain('laptop')

  await machines.setMachineVisibility('ada', 'm1', {
    level: 'organization',
    organizationId: 'acme',
  })
  const bob = await run('bob')
  const carl = await run('carl')
  expect(received).toEqual([`echo ${bob}`])
  expect(outcomes.get(bob)).toContain('ran')
  expect(outcomes.get(carl)).not.toContain('ran')

  await machines.setMachineVisibility('ada', 'm1', { level: 'private' })
  await run('bob')
  expect(received).toEqual([`echo ${bob}`])
  await hub.close()
})

test('a single-person hub still stops an agent at its daily wake-ups', async () => {
  const hub = await assembled('none')
  const created = await hub.agents.create('ada', { name: 'Looper' })
  if (!created.ok) throw new Error('no agent')
  const token = await hub.agents.newWebhook('ada', created.value.id)
  if (!token.ok) throw new Error('no webhook')
  // The hub's default limit is 100 wake-ups a day: the 101st webhook call wakes nothing.
  for (let index = 0; index < 101; index++) {
    await hub.agents.receiveWebhook(token.value, `call ${index}`, `request ${index}`)
    await hub.settle()
  }
  expect(hub.calls()).toBe(100)
  await hub.close()
})
