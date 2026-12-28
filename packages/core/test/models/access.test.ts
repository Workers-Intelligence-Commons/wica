import { knowing } from '../../src/known-rows.ts'
// The calls the models module makes for an agent, against fake providers (ADR 0050, 0049, 0047):
// Anthropic's linked billing from the link to the call it bills, OpenCode Go named as a coding
// agent where it is offered, and a model server reached directly or through a machine, for the
// person who adds it and for the agent that calls it.

import { expect, test } from 'bun:test'
import type { ModelPort } from '@workers-intelligence-commons/harness'
import type { ModelSignInEvent } from '@workers-intelligence-commons/wica-client/api'
import { Effect, Stream } from 'effect'
import type { Conversation } from '../../src/agents/port.ts'
import type { Principal } from '../../src/auth/port.ts'
import type { Authorization } from '../../src/authz/port.ts'
import { createModelAccess } from '../../src/models/access.ts'
import { everyProvider, offeredProviders } from '../../src/platform/providers.ts'
import {
  type LinkedBillingApp,
  workloadIdentityToken,
} from '../../src/models/adapters/linked-billing/sign-in.ts'
import type { ProviderWay } from '../../src/settings/port.ts'
import { waysOn } from '../fixtures/settings.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { ok } from '../../src/result.ts'
import { peopled } from '../storage.ts'
import { chatText, fakeNet, json, messagesText, type Route } from './fake-net.ts'

const ada = { kind: 'person', personId: 'ada' } as const
const person: Principal = { kind: 'person', personId: 'ada', credential: 'local', rights: [] }

const agentOf = (model: string, id = 'conv-1'): Conversation =>
  ({ id, owner: 'ada', organizationId: null, parentId: null, model, grants: {} }) as never

/** Every text a model's stream gave, or its failure's message. */
async function said(port: ModelPort): Promise<string> {
  const exit = await Effect.runPromiseExit(
    Stream.runCollect(
      port.stream({
        conversationId: 'conv-1',
        instructions: '',
        tools: [],
        view: [],
        toolSearch: false,
      }),
    ),
  )
  if (exit._tag === 'Failure') return `failed: ${String(exit.cause)}`
  return [...exit.value]
    .map((e) => e as { type: string; delta?: string; text?: string })
    .filter((e) => e.type === 'text_delta' || e.type === 'text')
    .map((e) => e.delta ?? e.text ?? '')
    .join('')
}

async function setUp(
  routes: Record<string, Route>,
  options: {
    ways?: readonly ProviderWay[]
    linkedBilling?: LinkedBillingApp
    machineFetch?: (principal: Principal, machineId: string) => typeof fetch
    machineOf?: (
      principal: Principal,
      machine: string,
    ) => Promise<ReturnType<typeof ok<string | null>>>
  } = {},
) {
  const net = fakeNet(routes)
  const { db, close } = await peopled.sqlite()
  await knowing(db, { organizations: ['team'], machines: { 'm-ada': 'ada', 'm-bob': 'bob' } })
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const asked: string[] = []
  const authorization: Pick<Authorization, 'may' | 'isGuest'> = {
    isGuest: async () => ok(false),
    may: async (principal, action) => {
      asked.push(`${principal.kind} ${action}`)
      return ok(true)
    },
  }
  let ids = 0
  const access = createModelAccess({
    store: ports.models,
    authorization,
    providers: () =>
      offeredProviders({
        setting: waysOn(options.ways),
        linkedBilling: options.linkedBilling ?? null,
        fetch: net.fetch,
        now: () => new Date(),
      }),
    known: () =>
      everyProvider({
        setting: waysOn(['chatgpt-plan', 'opencode-go']),
        fetch: net.fetch,
        now: () => new Date(),
      }),
    now: () => new Date(),
    newId: () => `id-${++ids}`,
    sleep: () => Bun.sleep(2),
    secrets,
    fetch: net.fetch,
    userAgent: 'Wica/1.2.3',
    ...(options.machineFetch ? { machineFetch: options.machineFetch } : {}),
    ...(options.machineOf ? { machineOf: options.machineOf } : {}),
  })
  return { access, net, secrets, asked, close }
}

const AUTH = 'https://auth.claude.com'
const API = 'https://api.anthropic.com'

test("Anthropic's linked billing links the organization once, then bills each call to its profile as the operator", async () => {
  const identityTokens: string[] = []
  const t = await setUp(
    {
      [`POST ${API}/v1/oauth/token`]: () =>
        json({ access_token: 'operator-token', expires_in: 3600 }),
      [`POST ${API}/v1/user_profiles`]: () => json({ id: 'uprof_ada', type: 'user_profile' }),
      [`POST ${AUTH}/v1/oauth/par`]: () =>
        json({ request_uri: 'urn:ietf:params:oauth:request_uri:r1', expires_in: 60 }),
      [`POST ${AUTH}/v1/oauth/token`]: () =>
        json({ connection_id: 'ocon_1', access_token: 'customer-token', token_type: 'Bearer' }),
      [`POST ${AUTH}/v1/oauth/revoke`]: () => json({ revoked_connection_ids: ['ocon_1'] }),
      [`POST ${API}/v1/messages`]: () => messagesText('Billed to Ada.'),
    },
    {
      linkedBilling: {
        clientId: 'clid_wica',
        clientAssertion: async () => 'client-assertion-jwt',
        operatorToken: workloadIdentityToken(
          {
            identityToken: async () => {
              identityTokens.push('idp-jwt')
              return 'idp-jwt'
            },
            federationRuleId: 'fdrl_1',
            organizationId: 'org-uuid',
            serviceAccountId: 'svac_1',
          },
          { fetch: ((...args) => t.net.fetch(...args)) as typeof fetch, now: () => new Date() },
        ),
      },
    },
  )
  const started = await t.access.signIn(
    ada,
    'anthropic',
    'ada',
    new AbortController().signal,
    async () => true,
    'https://wica.example/api/models/sign-ins/callback',
  )
  if (!started.ok) throw new Error(JSON.stringify(started.failure))
  const events: ModelSignInEvent[] = []
  for await (const event of started.value) {
    events.push(event)
    if (event.type !== 'open') continue
    const page = new URL(event.url)
    expect(`${page.origin}${page.pathname}`).toBe(`${AUTH}/oauth/authorize`)
    expect(Object.fromEntries(page.searchParams)).toEqual({
      client_id: 'clid_wica',
      request_uri: 'urn:ietf:params:oauth:request_uri:r1',
    })
    const pushed = JSON.parse(t.net.to('POST', `${AUTH}/v1/oauth/par`)[0]?.body ?? '{}')
    expect(pushed).toMatchObject({
      response_type: 'code',
      client_id: 'clid_wica',
      redirect_uri: 'https://wica.example/api/models/sign-ins/callback',
      scope: 'billing:attribution',
      connection_type: 'organization_shared',
      connection_auth_target: 'platform',
      user_profile_id: 'uprof_ada',
      code_challenge_method: 'S256',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: 'client-assertion-jwt',
    })
    // Claude names itself as the issuer of its answer.
    const back = new URLSearchParams({
      code: 'claude-code',
      state: pushed.state,
      iss: 'https://identity.anthropic.com/users',
    })
    expect((await t.access.callback(back)).ok).toBe(true)
  }
  expect(events.at(-1)).toMatchObject({
    type: 'done',
    warning: null,
    provider: { id: 'anthropic', connection: { kind: 'sign-in' } },
  })
  // The profile was created by the operator, for this owner.
  const profile = t.net.to('POST', `${API}/v1/user_profiles`)[0]
  expect(profile?.headers.get('authorization')).toBe('Bearer operator-token')
  expect(JSON.parse(profile?.body ?? '{}')).toMatchObject({
    external_user_details: { reference_id: 'person:ada' },
  })
  // The operator's token comes from workload identity federation, kept until it nears its end.
  expect(JSON.parse(t.net.to('POST', `${API}/v1/oauth/token`)[0]?.body ?? '{}')).toEqual({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: 'idp-jwt',
    federation_rule_id: 'fdrl_1',
    organization_id: 'org-uuid',
    service_account_id: 'svac_1',
  })

  expect(await said(t.access.modelOf(agentOf('anthropic/claude-fable-5-2')))).toBe('Billed to Ada.')
  const call = t.net.to('POST', `${API}/v1/messages`)[0]
  expect(call?.headers.get('authorization')).toBe('Bearer operator-token')
  expect(call?.headers.get('anthropic-user-profile-id')).toBe('uprof_ada')
  expect(call?.headers.get('anthropic-beta')).toBe('user-profiles-billing-2026-10-01')
  expect(JSON.parse(call?.body ?? '{}').billing_policy).toEqual({
    type: 'billing_policy',
    bill_to: 'user_profile',
  })
  expect(identityTokens).toHaveLength(1)

  // Unlinking ends the connection at Claude.
  expect((await t.access.disconnect(ada, 'anthropic')).ok).toBe(true)
  expect(JSON.parse(t.net.to('POST', `${AUTH}/v1/oauth/revoke`)[0]?.body ?? '{}')).toEqual({
    connection_id: 'ocon_1',
    client_id: 'clid_wica',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: 'client-assertion-jwt',
  })
  await t.close()
})

test('an answer that does not name Claude as its issuer links nothing', async () => {
  const t = await setUp(
    {
      [`POST ${API}/v1/user_profiles`]: () => json({ id: 'uprof_ada' }),
      [`POST ${AUTH}/v1/oauth/par`]: () => json({ request_uri: 'urn:r1' }),
    },
    {
      linkedBilling: {
        clientId: 'clid_wica',
        clientAssertion: async () => 'a',
        operatorToken: async () => 'operator-token',
      },
    },
  )
  const started = await t.access.signIn(
    ada,
    'anthropic',
    'ada',
    new AbortController().signal,
    async () => true,
    'https://wica.example/cb',
  )
  if (!started.ok) throw new Error('no sign-in')
  const events: ModelSignInEvent[] = []
  for await (const event of started.value) {
    events.push(event)
    if (event.type !== 'open') continue
    const state = JSON.parse(t.net.to('POST', `${AUTH}/v1/oauth/par`)[0]?.body ?? '{}').state
    await t.access.callback(new URLSearchParams({ code: 'c', state, iss: 'https://evil.example' }))
  }
  expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'refused' })
  expect(t.net.to('POST', `${AUTH}/v1/oauth/token`)).toEqual([])
  await t.close()
})

test('OpenCode Go is called as a coding agent, naming the session and Wica, only where it is offered', async () => {
  const routes = {
    'POST https://opencode.ai/inference/go/openai/v1/chat/completions': () => chatText('Coded.'),
  }
  const off = await setUp(routes)
  await off.secrets.write({ owner: ada, name: 'model:opencode-go' }, { kind: 'key', key: 'go-key' })
  expect(await said(off.access.modelOf(agentOf('opencode-go/deepseek-v4.1-flash')))).toContain(
    'failed',
  )
  expect(off.net.sent).toEqual([])
  await off.close()

  const on = await setUp(routes, { ways: ['opencode-go'] })
  await on.secrets.write({ owner: ada, name: 'model:opencode-go' }, { kind: 'key', key: 'go-key' })
  expect(await said(on.access.modelOf(agentOf('opencode-go/deepseek-v4.1-flash')))).toBe('Coded.')
  const call = on.net.sent[0]
  expect(call?.headers.get('authorization')).toBe('Bearer go-key')
  expect(call?.headers.get('x-opencode-session')).toBe('conv-1')
  expect(call?.headers.get('user-agent')).toBe('Wica/1.2.3')
  await on.close()
})

/** Ada and Bob each have a machine named laptop, which only its owner may use. */
const MACHINES = [
  { id: 'm-ada', name: 'laptop', owner: 'ada' },
  { id: 'm-bob', name: 'laptop', owner: 'bob' },
]
const ownMachines = async (principal: Principal, machine: string) =>
  ok(
    MACHINES.find((m) => m.owner === principal.personId && (m.id === machine || m.name === machine))
      ?.id ?? null,
  )

test('a model server behind a machine is reached through it, for the person who adds it and for the agent that calls it', async () => {
  const through: string[] = []
  const t = await setUp(
    {
      'GET http://100.80.210.91:8080/v1/models': () =>
        json({ data: [{ id: 'qwen3-coder', meta: { n_ctx_train: 65_536 } }] }),
      'POST http://100.80.210.91:8080/v1/chat/completions': () => chatText('From the laptop.'),
    },
    {
      machineFetch: (principal, machineId) => {
        return (async (input: string | URL | Request, init?: RequestInit) => {
          through.push(`${principal.kind} ${machineId}`)
          return t.net.fetch(input, init)
        }) as typeof fetch
      },
      machineOf: ownMachines,
    },
  )
  const added = await t.access.addServer(
    ada,
    {
      name: 'Laptop llama',
      baseUrl: 'http://100.80.210.91:8080/v1',
      api: 'chat-completions',
      machine: 'laptop',
    },
    person,
  )
  if (!added.ok) throw new Error(JSON.stringify(added.failure))
  expect(added.value).toMatchObject({ machine: 'm-ada', key: false })
  // The list, then llama.cpp's served context, both through the person's machine.
  expect(through).toEqual(['person m-ada', 'person m-ada'])

  const name = `${added.value.id}/qwen3-coder`
  const port = t.access.modelOf(agentOf(name))
  expect(port.contextSize).toBe(65_536)
  expect(await said(port)).toBe('From the laptop.')
  expect(through).toEqual(['person m-ada', 'person m-ada', 'agent m-ada'])
  expect(t.asked).toContain('agent model.use')
  // A server's model is free through Wica: its owner runs it.
  expect(t.access.pricesOf(agentOf(name))).toEqual({
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
  })
  await t.close()
})

test("a llama.cpp server's model takes the context the server serves, not the one it was trained on", async () => {
  const t = await setUp({
    'GET http://llama.test/v1/models': () =>
      json({ data: [{ id: 'm', owned_by: 'llamacpp', meta: { n_ctx_train: 131_072 } }] }),
    'GET http://llama.test/props': () => json({ default_generation_settings: { n_ctx: 16_384 } }),
  })
  const added = await t.access.addServer(
    ada,
    { name: 'Llama', baseUrl: 'http://llama.test/v1', api: 'chat-completions' },
    person,
  )
  if (!added.ok) throw new Error(JSON.stringify(added.failure))
  expect(t.access.modelOf(agentOf(`${added.value.id}/m`)).contextSize).toBe(16_384)
  await t.close()
})

test('a model whose server gives no size takes 262,144 tokens', async () => {
  const t = await setUp({ 'GET http://quiet.test/v1/models': () => json({ data: [{ id: 'm' }] }) })
  const added = await t.access.addServer(
    ada,
    { name: 'Quiet', baseUrl: 'http://quiet.test/v1', api: 'chat-completions' },
    person,
  )
  if (!added.ok) throw new Error(JSON.stringify(added.failure))
  expect(t.access.modelOf(agentOf(`${added.value.id}/m`)).contextSize).toBe(262_144)
  await t.close()
})

test('a server another person added is not reached by an agent that names it', async () => {
  const t = await setUp({
    'GET http://llama.test/v1/models': () => json({ data: [{ id: 'm' }] }),
    'POST http://llama.test/v1/chat/completions': () => chatText('Not yours.'),
  })
  const added = await t.access.addServer(
    { kind: 'person', personId: 'bob' },
    { name: 'Bob', baseUrl: 'http://llama.test/v1', api: 'chat-completions' },
    { ...person, personId: 'bob' },
  )
  if (!added.ok) throw new Error('not added')
  expect(await said(t.access.modelOf(agentOf(`${added.value.id}/m`)))).toContain('knows no model')
  expect(t.net.to('POST', 'http://llama.test/v1/chat/completions')).toEqual([])
  await t.close()
})

test("an organization's server keeps the machine its adder named, by identifier, and lists its models only to who may use that machine", async () => {
  const through: string[] = []
  const t = await setUp(
    {
      'GET http://100.80.210.91:8080/v1/models': () => json({ data: [{ id: 'qwen3-coder' }] }),
      'POST http://100.80.210.91:8080/v1/chat/completions': () => chatText('From a laptop.'),
    },
    {
      machineFetch: (principal, machineId) =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          through.push(`${principal.personId} ${machineId}`)
          return t.net.fetch(input, init)
        }) as typeof fetch,
      machineOf: ownMachines,
    },
  )
  const team = { kind: 'organization', organizationId: 'team' } as const
  const bob: Principal = { ...person, personId: 'bob' }
  // Ada may use no machine of Bob's, so she cannot send the server through it.
  const refused = await t.access.addServer(
    team,
    {
      name: 'Llama',
      baseUrl: 'http://100.80.210.91:8080/v1',
      api: 'chat-completions',
      machine: 'm-bob',
    },
    person,
  )
  expect(refused.ok ? null : refused.failure._tag).toBe('InvalidServer')
  const added = await t.access.addServer(
    team,
    {
      name: 'Llama',
      baseUrl: 'http://100.80.210.91:8080/v1',
      api: 'chat-completions',
      machine: 'laptop',
    },
    person,
  )
  if (!added.ok) throw new Error(JSON.stringify(added.failure))
  expect(added.value.machine).toBe('m-ada')
  const name = `${added.value.id}/qwen3-coder`
  const listed = async (principal: Principal) => {
    const views = await t.access.models({ principal, organizationId: 'team' })
    if (!views.ok) throw new Error(views.failure._tag)
    return views.value.models.filter((m) => m.provider.id === added.value.id).map((m) => m.id)
  }
  expect(await listed(person)).toEqual([name])
  // Bob's own laptop is another machine: he sees nothing of the list Ada's machine gave.
  expect(await listed(bob)).toEqual([])
  // Bob's agent asks for Ada's machine by its identifier, never for his own laptop.
  through.length = 0
  await said(
    t.access.modelOf({ ...agentOf(name), owner: 'bob', organizationId: 'team' } as Conversation),
  )
  expect(through).toEqual(['bob m-ada'])
  await t.close()
})

test('a key given for a provider this Wica no longer offers can still be erased', async () => {
  const t = await setUp({})
  const name = 'model:opencode-go'
  await t.secrets.write({ owner: ada, name }, { kind: 'key', key: 'a-key' })
  const access = async () => {
    const found = await t.access.access(ada)
    if (!found.ok) throw new Error(found.failure._tag)
    return found.value
  }
  const before = await access()
  expect(before.providers.map(({ id }) => id)).not.toContain('opencode-go')
  expect(before.withdrawn).toMatchObject([{ id: 'opencode-go', name: 'OpenCode Go' }])
  expect((await t.access.disconnect(ada, 'opencode-go')).ok).toBe(true)
  expect((await access()).withdrawn).toEqual([])
  expect(await t.secrets.list(ada)).toEqual({ ok: true, value: [] })
  // One nobody has a key of, and a name nobody knows, are still refused or change nothing.
  expect((await t.access.disconnect(ada, 'nowhere')).ok).toBe(false)
  await t.close()
})
