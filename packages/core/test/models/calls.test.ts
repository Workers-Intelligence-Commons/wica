// The model an agent calls, as every platform assembles it (ADR 0022, 0050): the Test provider
// with no access at all, the model a message names, and a provider paid by the agent's payer,
// otherwise by the instance, with a ChatGPT plan's token refreshed once however many calls need
// it, and only where the deployment offers the plan.

import { expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/harness'
import { upgradeWebSocket } from 'hono/bun'
import { sqliteJournal } from '../../src/agents/adapters/sqlite/journal.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import type { SecretRef } from '../../src/secrets/port.ts'
import { databases } from '../storage.ts'
import type { ProviderWay } from '../../src/settings/port.ts'
import { savedSettings, waysOn } from '../fixtures/settings.ts'
import { json, recordingOpenAi } from './fake-net.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'

/** OpenAI's token endpoint, which rotates the tokens at each refresh and records each one. */
function tokenEndpoint(faux: ReturnType<typeof recordingOpenAi>) {
  const refreshes: URLSearchParams[] = []
  faux.routes['POST https://auth.openai.com/api/accounts/oauth/token'] = async (sent) => {
    const form = new URLSearchParams(sent.body)
    refreshes.push(form)
    await Bun.sleep(20)
    const n = refreshes.length + 1
    return json({
      access_token: `access-${n}`,
      refresh_token: `refresh-${n}`,
      expires_in: 3600,
      scope: 'openid offline_access resource.invoke chatgpt.tokens.use.direct',
    })
  }
  return refreshes
}

async function assembled(options: { namedCalls?: boolean; ways?: readonly ProviderWay[] } = {}) {
  const namedCalls = options.namedCalls ?? true
  const { db, close } = await databases.sqlite()
  const faux = recordingOpenAi()
  const refreshes = tokenEndpoint(faux)
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
    sleep: () => Bun.sleep(1),
  })
  const pending = new Set<Promise<unknown>>()
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    quotas: { kind: 'none' },
    secrets,
    modelFetch: faux.fetch,
    settings: await savedSettings(ports.settings, secrets, { providers: waysOn(options.ways) }),
    testModels: { delayMs: 0, namedCalls },
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const journal = sqliteJournal(db, sqliteSyncLog)
  return {
    agents: wica.agents,
    ports,
    secrets,
    faux,
    refreshes,
    items: (id: string): Promise<readonly Item[]> => journal.read(id),
    settle: async () => {
      while (pending.size > 0) await Promise.all(pending)
    },
    close: async () => {
      await wica.close()
      await close()
    },
  }
}

const say = (text: string) => [{ type: 'text' as const, text }]
const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

test('with no access at all, an agent that names no model answers through the Test provider', async () => {
  const t = await assembled()
  const agent = value(await t.agents.create('ada', { name: 'Trial' }))
  value(await t.agents.send('ada', agent.id, say('Hello.')))
  await t.settle()
  const texts = (await t.items(agent.id)).filter((i) => i.kind === 'text')
  expect(texts).toHaveLength(1)
  expect(texts[0]).toMatchObject({ text: expect.stringContaining('Test provider') })
  await t.close()
})

test('the model a message names answers it: one asks a question, one calls a tool', async () => {
  const t = await assembled()
  const agent = value(await t.agents.create('ada', { name: 'Trial' }))
  value(await t.agents.send('ada', agent.id, say('Ask me.'), { model: 'test/questions' }))
  await t.settle()
  const asked = (await t.items(agent.id)).filter((i) => i.kind === 'tool_call')
  expect(asked).toEqual([
    expect.objectContaining({
      tool: 'ask_user',
      input: expect.objectContaining({ kind: 'choice' }),
    }),
  ])
  const thread = value(await t.agents.startConversation('ada', 'Tools'))
  value(await t.agents.send('ada', thread.id, say('Use a tool.'), { model: 'test/tools' }))
  await t.settle()
  const items = await t.items(thread.id)
  // A conversation without agent has no timers, so the call goes to a tool that reads and changes nothing.
  expect(items.filter((i) => i.kind === 'tool_call')).toEqual([
    expect.objectContaining({ tool: 'search_history' }),
  ])
  expect(items.at(-1)).toMatchObject({
    kind: 'text',
    text: expect.stringContaining('The tool answered'),
  })
  expect(value(await t.agents.get('ada', thread.id)).model).toBe('test/tools')
  await t.close()
})

test('the tool model calls the tool a message names, with its input', async () => {
  const t = await assembled()
  const thread = value(await t.agents.startConversation('ada', 'Named tool'))
  const asked = JSON.stringify({ tool: 'search_history', input: { query: 'tea' } })
  value(await t.agents.send('ada', thread.id, say(asked), { model: 'test/tools' }))
  await t.settle()
  const unknown = JSON.stringify({ tool: 'no_such_tool', input: {} })
  value(await t.agents.send('ada', thread.id, say(unknown), { model: 'test/tools' }))
  await t.settle()
  const items = await t.items(thread.id)
  expect(items.filter((i) => i.kind === 'tool_call')).toEqual([
    expect.objectContaining({ tool: 'search_history', input: { query: 'tea' } }),
  ])
  expect(items.at(-1)).toMatchObject({ kind: 'text', text: 'There is no tool to call here.' })
  await t.close()
})

test('outside a test mode, a message naming a tool is an ordinary message', async () => {
  const t = await assembled({ namedCalls: false })
  const thread = value(await t.agents.startConversation('ada', 'Named tool'))
  const asked = JSON.stringify({ tool: 'search_history', input: { query: 'tea' } })
  value(await t.agents.send('ada', thread.id, say(asked), { model: 'test/tools' }))
  await t.settle()
  const calls = (await t.items(thread.id)).filter((i) => i.kind === 'tool_call')
  // The harmless call the model makes for any message, with no input of the message's.
  expect(calls).toEqual([expect.objectContaining({ tool: 'search_history', input: {} })])
  await t.close()
})

test("an agent's calls use its payer's access, otherwise the instance's", async () => {
  const t = await assembled()
  const key = (owner: SecretRef['owner'], text: string) =>
    t.secrets.write({ owner, name: t.faux.secretName }, { kind: 'key', key: text })
  const { orgs } = t.ports
  await orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const own = value(await t.agents.create('bob', { name: 'Own', model: t.faux.name }))
  const forAcme = value(
    await t.agents.create('bob', { name: 'Acme', model: t.faux.name, organizationId: 'acme' }),
  )
  const call = async (agentId: string) => {
    value(await t.agents.send('bob', agentId, say('Hello.')))
    await t.settle()
  }

  await call(own.id)
  expect(t.faux.keys).toEqual([])
  expect((await t.items(own.id)).at(-1)).toMatchObject({
    kind: 'model_failed',
    error: expect.stringContaining('Nobody connected OpenAI'),
  })

  await key({ kind: 'instance' }, 'instance-key')
  await call(own.id)
  await call(forAcme.id)
  await key({ kind: 'person', personId: 'bob' }, 'bob-key')
  await key({ kind: 'organization', organizationId: 'acme' }, 'acme-key')
  await call(own.id)
  await call(forAcme.id)
  expect(t.faux.keys).toEqual(['instance-key', 'instance-key', 'bob-key', 'acme-key'])
  await t.close()
})

/** A ChatGPT plan's sign-in, as Wica keeps it, whose access token expired. */
const expiredPlan = {
  kind: 'oauth',
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: new Date(Date.now() - 1000),
  extra: { way: 'chatgpt-plan', clientId: 'oaiapp_wica', hostId: 'urn:uuid:x', subject: 's' },
} as const

test("a ChatGPT plan's expired token is refreshed once for many calls, which all get the new one", async () => {
  const t = await assembled({ ways: ['chatgpt-plan'] })
  await t.secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: t.faux.secretName },
    expiredPlan,
  )
  const agents = await Promise.all(
    Array.from({ length: 4 }, async (_, n) =>
      value(await t.agents.create('ada', { name: `A${n}`, model: t.faux.name })),
    ),
  )
  await Promise.all(agents.map((a) => t.agents.send('ada', a.id, say('Hello.'))))
  await t.settle()
  // The issued client refreshes for the API, without asking for scopes again.
  expect(t.refreshes.map((f) => Object.fromEntries(f))).toEqual([
    {
      grant_type: 'refresh_token',
      client_id: 'oaiapp_wica',
      refresh_token: 'refresh-1',
      resource: 'https://api.openai.com/v1',
    },
  ])
  expect(t.faux.keys).toEqual(Array.from({ length: 4 }, () => 'access-2'))
  await t.close()
})

test('a ChatGPT plan pays for nothing on a deployment that does not offer it', async () => {
  const t = await assembled()
  await t.secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: t.faux.secretName },
    expiredPlan,
  )
  const agent = value(await t.agents.create('ada', { name: 'Plan', model: t.faux.name }))
  value(await t.agents.send('ada', agent.id, say('Hello.')))
  await t.settle()
  expect(t.refreshes).toEqual([])
  expect(t.faux.keys).toEqual([])
  expect((await t.items(agent.id)).at(-1)).toMatchObject({
    kind: 'model_failed',
    error: expect.stringContaining('does not work on this Wica'),
  })
  await t.close()
})
