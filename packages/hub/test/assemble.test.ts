// The hub as every platform assembles it: the quotas go around each agent's model, so a capped
// agent stops calling its model once its budget is spent (ADR 0005).

import { expect, test } from 'bun:test'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { assembleHub } from '../src/platform/assemble.ts'
import { inProcessWake } from '../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import { databases } from './storage.ts'

const MILLION = 1_000_000

async function assembled(quotas: 'none' | 'caps') {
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
    agentsStorage: sqliteAgentsStorage(db, wake),
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    model: () => model,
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
  })
  return {
    agents: hub.agents,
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
