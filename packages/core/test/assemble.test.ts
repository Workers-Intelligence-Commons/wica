import { GUEST_PROVIDER } from '../src/auth/port.ts'
// Wica as every platform assembles it: the quotas go around each agent's model, so a capped
// agent stops calling its model once its budget is spent (ADR 0005).

import { expect, test } from 'bun:test'
import { callTool, reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { recordingOpenAi } from './models/fake-net.ts'
import { conversations } from '../src/agents/adapters/sqlite/schema.ts'
import { assembleWica, tasksGoneNotices } from '../src/platform/assemble.ts'
import { createSecrets, environmentMasterKey } from '../src/platform/secrets.ts'
import { inProcessWake } from '../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import { knowing } from '../src/known-rows.ts'
import { peopled } from './storage.ts'
import { toolsFromPromise } from '@workers-intelligence-commons/harness'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import { memoryFiles } from './fixtures/memory-files.ts'

const MILLION = 1_000_000

async function assembled(
  quotas: 'none' | 'caps',
  extra: Partial<Parameters<typeof assembleWica>[0]> = {},
) {
  const { db, close } = await peopled.sqlite()
  const wake = inProcessWake()
  let calls = 0
  const pending = new Set<Promise<unknown>>()
  // Each answer reports a million input tokens, which cost 1 at the prices of an instance that set none.
  const model = scriptedModel(
    () => {
      calls++
      return reply('Done.')
    },
    { usage: () => ({ input: MILLION, output: 0, cacheRead: 0, cacheWrite: 0 }) },
  )
  const ports = sqlitePorts(db)
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: model },
    quotas: quotas === 'none' ? { kind: 'none' } : { kind: 'caps' },
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
    ...extra,
  })
  return {
    agents: wica.agents,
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
  const wica = await assembled('caps')
  const created = await wica.agents.create('ada', { name: 'Spender' })
  if (!created.ok) throw new Error('no agent')
  const id = created.value.id
  expect(await wica.agents.setBudget('ada', id, { kind: 'amount', amount: 1 })).toEqual({
    ok: true,
    value: undefined,
  })
  await wica.agents.send('ada', id, say('First.'))
  await wica.settle()
  expect(wica.calls()).toBe(1)
  await wica.agents.send('ada', id, say('Second.'))
  await wica.settle()
  expect(wica.calls()).toBe(1)
  await wica.close()
})

test('a single-person instance counts nothing', async () => {
  const wica = await assembled('none')
  const created = await wica.agents.create('ada', { name: 'Spender' })
  if (!created.ok) throw new Error('no agent')
  const id = created.value.id
  await wica.agents.setBudget('ada', id, { kind: 'amount', amount: 1 })
  await wica.agents.send('ada', id, say('First.'))
  await wica.settle()
  await wica.agents.send('ada', id, say('Second.'))
  await wica.settle()
  expect(wica.calls()).toBe(2)
  await wica.close()
})

test("an agent that names a model calls it with its person's key, read at the call", async () => {
  const provider = recordingOpenAi()
  const { db, close } = await peopled.sqlite()
  const secrets = createSecrets({
    store: sqlitePorts(db).secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const wica = await assembled('none', { secrets, modelFetch: provider.fetch })
  await secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: provider.secretName },
    { kind: 'key', key: 'ada-key' },
  )
  const created = await wica.agents.create('ada', { name: 'Own model', model: provider.name })
  if (!created.ok) throw new Error('no agent')
  await wica.agents.send('ada', created.value.id, say('Hello.'))
  await wica.settle()
  expect(provider.keys).toEqual(['ada-key'])
  expect(wica.calls()).toBe(0)
  await wica.close()
  close()
})

test("an agent's limit counts each call at the price of the model that answered it", async () => {
  // A million tokens of input to GPT-6.1 Terra cost a dollar: one call spends the limit of a dollar.
  const dear = recordingOpenAi({ inputTokens: MILLION })
  const { db, close } = await peopled.sqlite()
  const secrets = createSecrets({
    store: sqlitePorts(db).secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  // The deployment's prices cost a dollar per million tokens: they are the instance model's only.
  const wica = await assembled('caps', { secrets, modelFetch: dear.fetch })
  await secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: dear.secretName },
    { kind: 'key', key: 'ada-key' },
  )
  const created = await wica.agents.create('ada', { name: 'Dear', model: dear.name })
  if (!created.ok) throw new Error('no agent')
  await wica.agents.setBudget('ada', created.value.id, { kind: 'amount', amount: 1 })
  await wica.agents.send('ada', created.value.id, say('First.'))
  await wica.settle()
  await wica.agents.send('ada', created.value.id, say('Second.'))
  await wica.settle()
  expect(dear.keys).toEqual(['ada-key'])

  await wica.close()
  close()
})

test('an agent that spends for an organization stops calling its key once its person leaves', async () => {
  const provider = recordingOpenAi()
  const { db, close } = await peopled.sqlite()
  await knowing(db, { organizations: ['acme'] })
  const secrets = createSecrets({
    store: sqlitePorts(db).secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const wica = await assembled('none', { secrets, modelFetch: provider.fetch })
  const { orgs } = wica.ports
  await orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await secrets.write(
    { owner: { kind: 'organization', organizationId: 'acme' }, name: provider.secretName },
    { kind: 'key', key: 'acme-key' },
  )
  const created = await wica.agents.create('bob', {
    name: 'For Acme',
    model: provider.name,
    organizationId: 'acme',
  })
  if (!created.ok) throw new Error('no agent')
  await wica.agents.send('bob', created.value.id, say('Hello.'))
  await wica.settle()
  expect(provider.keys).toEqual(['acme-key'])

  await orgs.setMember('acme', { personId: 'bob', role: 'viewer' })
  await wica.agents.send('bob', created.value.id, say('As a viewer.'))
  await wica.settle()
  await orgs.removeMember('acme', 'bob')
  await wica.agents.send('bob', created.value.id, say('Gone.'))
  await wica.settle()
  expect(provider.keys).toEqual(['acme-key'])
  expect(wica.calls()).toBe(0)
  await wica.close()
  close()
})

test('an agent that names a model Wica does not know calls no model', async () => {
  const provider = recordingOpenAi()
  const wica = await assembled('none', { modelFetch: provider.fetch })
  const created = await wica.agents.create('ada', { name: 'Unknown', model: 'nowhere/none' })
  if (!created.ok) throw new Error('no agent')
  await wica.agents.send('ada', created.value.id, say('Hello.'))
  await wica.settle()
  expect(provider.keys).toEqual([])
  expect(wica.calls()).toBe(0)
  await wica.close()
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
  const wica = await assembled('none', {
    machines: { links: inProcessLinks() },
    toolSources: () => [connector],
  })
  const agent = await wica.agents.create('ada', { name: 'Hands' })
  await wica.ports.auth.people.link(
    'guest:g',
    { provider: GUEST_PROVIDER, subject: 'g' },
    new Date(),
  )
  const thread = await wica.agents.startConversation('guest:g', 'Hi')
  if (!agent.ok || !thread.ok) throw new Error('nothing created')
  await wica.agents.send('ada', agent.value.id, say('Hello.'))
  await wica.agents.send('guest:g', thread.value.id, say('Hello.'))
  await wica.settle()
  const names = (id: string) =>
    wica.model.requests.find((r) => r.conversationId === id)?.tools.map((t) => t.name) ?? []
  expect(names(agent.value.id)).toEqual(
    expect.arrayContaining(['machines__list_machines', 'notion__search']),
  )
  expect(names(thread.value.id)).toEqual([])
  await wica.close()
})

test('every source of tools asks the one authorization, and gives nothing it refuses', async () => {
  // The walk of the tool sources (ADR 0040): Wica's own tools, the Machines MCP, the
  // Connectors, the person's other sources, the skills and creating one. With every right to use
  // a tool refused, the agent still talks to its model, which sees no tool at all.
  const source = toolsFromPromise({
    list: () => [
      {
        name: 'other__tool',
        description: 'x',
        inputSchema: { type: 'object' },
        modes: ['awaited'],
      },
    ],
    run: async () => ({ type: 'done', output: [] }),
  })
  const asked = new Set<string>()
  const talking = new Set([
    'conversation.see',
    'conversation.talk',
    'conversation.start',
    'model.use',
    'secret.use',
  ])
  const { db, close } = await peopled.sqlite()
  const ports = sqlitePorts(db)
  const recording = {
    ...ports,
    authorization: {
      ...ports.authorization,
      may: async (...args: Parameters<typeof ports.authorization.may>) => {
        asked.add(args[1])
        return talking.has(args[1])
          ? ports.authorization.may(...args)
          : { ok: true as const, value: false }
      },
    },
  }
  const at = new Date()
  await ports.skills.create({
    id: 's1',
    name: 'notes',
    description: 'Take notes',
    body: 'Write them down.',
    placement: { owner: { kind: 'person', personId: 'ada' }, visibility: { level: 'private' } },
    createdBy: 'ada',
    createdAt: at,
    updatedAt: at,
  })
  const model = scriptedModel(() => reply('Done.'))
  const pending = new Set<Promise<unknown>>()
  const assembledWica = assembleWica({
    ports: recording,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: model },
    quotas: { kind: 'none' },
    machines: { links: inProcessLinks() },
    toolSources: () => [source],
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const agent = await assembledWica.agents.create('ada', { name: 'Walker' })
  if (!agent.ok) throw new Error('no agent')
  await assembledWica.agents.send('ada', agent.value.id, say('Hello.'))
  while (pending.size > 0) await Promise.all(pending)
  const request = model.requests.find((r) => r.conversationId === agent.value.id)
  expect(request?.tools.map((t) => t.name)).toEqual([])
  for (const action of ['agent.tools', 'machine.use', 'connector.use', 'skill.use'])
    expect([action, asked.has(action)]).toEqual([action, true])
  await close()
})

test('a background call on an offline machine reaches it after Wica restarted, and its outcome wakes the agent', async () => {
  const { db, close } = await peopled.sqlite()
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
    const wica = assembleWica({
      ports,
      agentsStorage: sqliteAgentsStorage(db),
      files: memoryFiles(),
      wake: inProcessWake(),
      upgradeWebSocket,
      auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
      now: () => new Date(),
      defaultModel: { id: 'scripted', port: model },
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
    return { wica, links, settle }
  }

  const before = start()
  await before.wica.agents.setPermissionRules('ada', [{ tool: 'machines__*', answer: 'allow' }])
  const created = await before.wica.agents.create('ada', { name: 'Builder' })
  if (!created.ok) throw new Error('no agent')
  await before.wica.agents.send('ada', created.value.id, say('Build it.'))
  // The call is kept and the turn ends, then the process stops while the machine is still
  // offline.
  for (let tries = 0; tries < 400; tries++) {
    const kept = await ports.machines.backgroundCalls()
    const [claim] = await db.select({ holder: conversations.claimHolder }).from(conversations)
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
    // These tests forward nothing through the machine.
    forward: async () =>
      ({ ok: false, failure: { _tag: 'Failed', message: 'no forwarding here' } }) as const,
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
    // These tests forward nothing through the machine.
    forward: async () =>
      ({ ok: false, failure: { _tag: 'Failed', message: 'no forwarding here' } }) as const,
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
  const wica = await assembled('none', {
    machines: { links },
    defaultModel: { id: 'scripted', port: model },
  })
  const { orgs, machines } = wica.ports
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
    await wica.agents.setPermissionRules(person, [{ tool: 'machines__*', answer: 'allow' }])
    const agent = await wica.agents.create(person, {
      name: `Hands ${received.length}-${outcomes.size}`,
    })
    if (!agent.ok) throw new Error('no agent')
    await wica.agents.send(person, agent.value.id, say('Run it.'))
    await wica.settle()
    return agent.value.id
  }

  const bobBefore = await run('bob')
  expect(received).toEqual([])
  expect(outcomes.get(bobBefore)).toContain('laptop')

  await machines.setMachineVisibility(
    'ada',
    'm1',
    {
      level: 'organization',
      organizationId: 'acme',
    },
    new Date(0),
  )
  const bob = await run('bob')
  const carl = await run('carl')
  expect(received).toEqual([`echo ${bob}`])
  expect(outcomes.get(bob)).toContain('ran')
  expect(outcomes.get(carl)).not.toContain('ran')

  await machines.setMachineVisibility('ada', 'm1', { level: 'private' }, new Date(0))
  await run('bob')
  expect(received).toEqual([`echo ${bob}`])
  await wica.close()
})

test('a single-person instance still stops an agent at its daily wake-ups', async () => {
  const wica = await assembled('none')
  const created = await wica.agents.create('ada', { name: 'Looper' })
  if (!created.ok) throw new Error('no agent')
  const token = await wica.agents.newWebhook('ada', created.value.id)
  if (!token.ok) throw new Error('no webhook')
  // Wica's default limit is 100 wake-ups a day: the 101st webhook call wakes nothing.
  for (let index = 0; index < 101; index++) {
    await wica.agents.receiveWebhook(token.value, `call ${index}`, `request ${index}`)
    await wica.settle()
  }
  expect(wica.calls()).toBe(100)
  await wica.close()
})
