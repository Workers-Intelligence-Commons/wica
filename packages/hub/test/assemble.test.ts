// The hub as every platform assembles it: the quotas go around each agent's model, so a capped
// agent stops calling its model once its budget is spent (ADR 0005).

import { expect, test } from 'bun:test'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { fauxAssistantMessage, fauxProvider, fauxText } from '@earendil-works/pi-ai'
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
  const hub = assembleHub({
    ports: sqlitePorts(db),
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
  handle.setResponses([fauxAssistantMessage([fauxText('From the provider.')])])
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
