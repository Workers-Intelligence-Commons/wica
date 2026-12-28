// Access to models through the published client against a real server (ADR 0008, 0022, 0050,
// 0049): the models the composer offers, the providers each level connects in the order people
// prefer them, keys, the sign-ins Wica runs with ChatGPT and OpenRouter against fake providers,
// the model servers a level adds, and the model a message names.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import {
  createWicaClient,
  type ModelAccessOwner,
  type ModelSignInBack,
  type ModelSignInEvent,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { SUBSCRIPTION_WARNING, TERMS_NOTICE } from '../../src/models/port.ts'
import { type RunningWica, startSinglePersonWica } from '../fixtures/wica.ts'
import { fakeNet, json, withKeys } from './fake-net.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const tagOf = (result: { ok: true } | { ok: false; failure: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure._tag

const ISSUER = 'https://auth.openai.com'
const ISSUED_CLIENT = 'oaiapp_wica_1'
const PLAN_SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }

/** What the fake OpenAI does at its token endpoint: the scope it grants and whose ID token. */
const openAi = { scope: PLAN_SCOPE, subject: 'user-ada', nonce: '' }

const idToken = (audience: string) =>
  new SignJWT({ nonce: openAi.nonce, email: 'ada@example.org' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(ISSUER)
    .setAudience(audience)
    .setSubject(openAi.subject)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey)

const net = fakeNet({
  'GET https://api.openai.com/v1/models': withKeys(['ada-key', 'acme-key', 'instance-key'], () =>
    json({ data: [{ id: 'gpt-6.1-terra' }, { id: 'gpt-unsized' }] }),
  ),
  'GET https://auth.openai.com/.well-known/openid-configuration': () =>
    json({
      issuer: ISSUER,
      jwks_uri: `${ISSUER}/.well-known/jwks.json`,
      revocation_endpoint: `${ISSUER}/api/accounts/oauth/revoke`,
    }),
  'GET https://auth.openai.com/.well-known/jwks.json': () => json({ keys: [jwk] }),
  'POST https://auth.openai.com/api/accounts/oauth/token': async (sent) => {
    const form = new URLSearchParams(sent.body)
    if (form.get('code') !== 'good-code')
      return json({ error: 'invalid_grant', error_description: 'The code is wrong.' }, 400)
    return json({
      access_token: 'plan-access',
      refresh_token: 'plan-refresh',
      id_token: await idToken(form.get('client_id') ?? ''),
      expires_in: 3600,
      scope: openAi.scope,
    })
  },
  'POST https://auth.openai.com/api/accounts/oauth/revoke': () => new Response(null),
  'POST https://openrouter.ai/api/v1/auth/keys': (sent) => {
    const body = JSON.parse(sent.body) as { code: string }
    return body.code === 'or-code'
      ? json({ key: 'sk-or-signed-in' })
      : json({ error: { message: 'Invalid code' } }, 403)
  },
  'GET https://openrouter.ai/api/v1/models': () =>
    json({ data: [{ id: 'moonshot/kimi-k3', name: 'Kimi K3', context_length: 262_144 }] }),
  'GET http://llama.test:8080/v1/models': withKeys(['llama-key'], () =>
    json({ data: [{ id: 'qwen3-coder', meta: { n_ctx_train: 65_536 } }] }),
  ),
})

let wica: RunningWica
let client: WicaClient
/** The browser that comes back from the provider, which may carry no session. */
let sessionless: WicaClient

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Done.'), {
    secrets: true,
    models: { fetch: net.fetch, ways: ['chatgpt-plan'] },
  })
  const cookie = await wica.launch()
  // The one person of a local Wica administers it (ADR 0040); these tests name them when needed.
  await wica.ports.orgs.forgetInstanceAdmin('local')
  client = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
    webSocket: (url) => new WebSocket(url, { headers: { cookie } } as never),
  })
  sessionless = createWicaClient({ url: wica.url })
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

/**
 * Runs a sign-in to `provider`: once Wica opens the provider's page, the browser comes back to
 * the address the page names with what `back` gives, without the person's cookie, as from the
 * provider's site. Returns the events and the page Wica opened.
 */
async function signIn(
  provider: string,
  back: (page: URL) => Record<string, string>,
  owner?: ModelAccessOwner,
  beforeBack: (page: URL) => Promise<unknown> = async () => undefined,
): Promise<{ events: ModelSignInEvent[]; page: URL; landed: ModelSignInBack | null }> {
  const events: ModelSignInEvent[] = []
  let page = new URL('about:blank')
  let landed: ModelSignInBack | null = null
  for await (const event of value(await client.signInModel(provider, owner))) {
    events.push(event)
    if (event.type === 'open') {
      page = new URL(event.url)
      openAi.nonce = page.searchParams.get('nonce') ?? ''
      const to = new URL(
        page.searchParams.get('redirect_uri') ?? page.searchParams.get('callback_url') ?? '',
      )
      const query = back(page)
      for (const [k, v] of Object.entries(query)) to.searchParams.set(k, v)
      await beforeBack(page)
      landed = await comeBack(to)
    }
  }
  return { events, page, landed }
}

/**
 * Follows the browser back from the provider, without the person's cookie: the address sends it
 * on to the interface's page, which asks how the sign-in ended, as soon as it is drawn.
 */
async function comeBack(to: URL | string): Promise<ModelSignInBack | null> {
  const callback = await fetch(to, { redirect: 'manual' })
  expect(callback.status).toBe(303)
  const next = new URL(callback.headers.get('location') ?? '', wica.url)
  expect(next.pathname).toBe('/sign-in/model')
  const asked = await sessionless.modelSignInBack(next.searchParams.get('state') ?? '')
  if (asked.ok) return asked.value
  expect(asked.failure._tag).toBe('UnknownSignIn')
  return null
}

const stateOf = (page: URL) => page.searchParams.get('state') ?? ''

/** The person of the single-person instance. */
async function adaId(): Promise<string> {
  const people = value(await wica.ports.auth.people.list())
  const id = people[0]?.id
  if (id === undefined) throw new Error('no person')
  return id
}

const connectionOf = async (provider: string, owner?: ModelAccessOwner) =>
  value(await client.modelAccess(owner)).providers.find((p) => p.id === provider)?.connection

describe('access to models through the client', () => {
  test('with no access, the composer offers the Test models, which an agent naming none calls', async () => {
    const models = value(await client.models())
    expect(models.default).toBe('test/replies')
    expect(models.models.map((m) => m.id)).toEqual(['test/replies', 'test/tools', 'test/questions'])
    for (const model of models.models) {
      expect(model.provider).toEqual({ id: 'test', name: 'Test', logo: null })
      expect(model.reasoningLevels.length).toBeGreaterThan(0)
      expect(model.contextSize).toBeGreaterThan(0)
      expect(model.access).toBeNull()
    }
  })

  test('each level lists the providers in the order people prefer them, with a sign-in before the key', async () => {
    const access = value(await client.modelAccess())
    expect(access.notice).toBe(TERMS_NOTICE)
    expect(access.servers).toEqual([])
    expect(
      access.providers.map((p) => [p.id, p.signIn?.name ?? null, p.apiKey?.name ?? null]),
    ).toEqual([
      ['openai', 'Sign in with ChatGPT', 'OpenAI API key'],
      ['anthropic', null, 'Anthropic API key'],
      ['google', null, 'Google Gemini API key'],
      ['xai', null, 'xAI API key'],
      ['mistral', null, 'Mistral API key'],
      // OpenCode Go is offered only where the deployment turned it on.
      ['openrouter', 'Sign in with OpenRouter', 'OpenRouter API key'],
      ['test', null, null],
    ])
    expect(access.providers[0]).toMatchObject({
      logo: 'openai',
      signIn: { subscription: true },
      connection: null,
    })
  })

  test('a key connects a provider, whose sized models the composer offers until it is disconnected', async () => {
    const connected = value(await client.connectModelKey('openai', { key: 'ada-key' }))
    expect(connected.notice).toBe(TERMS_NOTICE)
    expect(connected.provider.connection?.kind).toBe('key')
    const offered = value(await client.models()).models.filter((m) => m.provider.id === 'openai')
    // A listed model that neither the list nor the description sizes is not offered.
    expect(offered).toEqual([
      {
        id: 'openai/gpt-6.1-terra',
        name: 'GPT-6.1 Terra',
        provider: { id: 'openai', name: 'OpenAI', logo: 'openai' },
        reasoningLevels: ['off', 'low', 'medium', 'high', 'xhigh', 'max'],
        contextSize: 1_050_000,
        access: 'person',
      },
    ])
    value(await client.disconnectModel('openai'))
    expect(value(await client.models()).models.some((m) => m.provider.id === 'openai')).toBe(false)
    expect(await connectionOf('openai')).toBeNull()
  })

  test('a ChatGPT sign-in registers this installation on 127.0.0.1, checks the identity, keeps the plan, and warns once', async () => {
    const first = await signIn('openai', (page) => ({
      code: 'good-code',
      state: stateOf(page),
      client_id: ISSUED_CLIENT,
    }))
    const asked = Object.fromEntries(first.page.searchParams)
    expect(`${first.page.origin}${first.page.pathname}`).toBe(
      'https://auth.openai.com/api/accounts/authorize',
    )
    expect(asked).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'Wica',
      response_type: 'code',
      scope: PLAN_SCOPE,
      resource: 'https://api.openai.com/v1',
      code_challenge_method: 'S256',
      redirect_uri: `${wica.url}/auth/callback`,
    })
    expect(asked).not.toHaveProperty('ext_agent_host_id')
    expect(first.events.map((e) => e.type)).toEqual(['started', 'open', 'done'])
    // The page the browser came back to knew it at once.
    expect(first.landed).toEqual({
      provider: { id: 'openai', name: 'OpenAI' },
      end: { type: 'done' },
    })
    expect(first.events.at(-1)).toMatchObject({
      type: 'done',
      notice: TERMS_NOTICE,
      warning: SUBSCRIPTION_WARNING,
      provider: { id: 'openai', connection: { kind: 'sign-in' } },
    })
    const exchange = new URLSearchParams(
      net.to('POST', `${ISSUER}/api/accounts/oauth/token`).at(-1)?.body,
    )
    expect(Object.fromEntries(exchange)).toMatchObject({
      grant_type: 'authorization_code',
      client_id: ISSUED_CLIENT,
      code: 'good-code',
      redirect_uri: asked.redirect_uri,
      resource: 'https://api.openai.com/v1',
    })
    expect(exchange.get('code_verifier')).toBeTruthy()

    // A later sign-in uses the issued client and names the same person.
    const again = await signIn('openai', (page) => ({ code: 'good-code', state: stateOf(page) }))
    const reasked = Object.fromEntries(again.page.searchParams)
    expect(reasked).toMatchObject({
      client_id: ISSUED_CLIENT,
      login_hint: 'ada@example.org',
    })
    expect(reasked).not.toHaveProperty('ext_agent_host_id')
    expect(reasked).not.toHaveProperty('id_token_hint')
    expect(reasked).not.toHaveProperty('agent_name_hint')
    expect(again.events.at(-1)).toMatchObject({ type: 'done', warning: null })
    value(await client.disconnectModel('openai'))
    // Disconnecting ends the sign-in at OpenAI too.
    const revoked = net.to('POST', `${ISSUER}/api/accounts/oauth/revoke`).at(-1)
    expect(Object.fromEntries(new URLSearchParams(revoked?.body))).toEqual({
      token: 'plan-refresh',
      token_type_hint: 'refresh_token',
      client_id: ISSUED_CLIENT,
    })
  })

  test('a ChatGPT sign-in that does not grant the plan, or whose code is refused, connects nothing', async () => {
    openAi.scope = 'openid profile email offline_access'
    const narrow = await signIn('openai', (page) => ({
      code: 'good-code',
      state: stateOf(page),
      client_id: ISSUED_CLIENT,
    }))
    openAi.scope = PLAN_SCOPE
    expect(narrow.events.at(-1)).toMatchObject({
      type: 'failed',
      code: 'refused',
      reason: expect.stringContaining('did not allow Wica to use your plan'),
    })
    const wrong = await signIn('openai', (page) => ({
      code: 'wrong',
      state: stateOf(page),
      client_id: ISSUED_CLIENT,
    }))
    expect(wrong.events.at(-1)).toMatchObject({
      type: 'failed',
      code: 'refused',
      reason: 'ChatGPT refused the code: invalid_grant.',
    })
    // The page the browser came back to says the same, with ChatGPT's code for it.
    expect(wrong.landed?.end).toEqual({
      type: 'failed',
      code: 'refused',
      reason: 'ChatGPT refused the code: invalid_grant.',
    })
    expect(narrow.landed?.end).toMatchObject({ type: 'failed', code: 'refused' })
    expect(await connectionOf('openai')).toBeNull()
  })

  test("a person who refuses on the provider's page is told so on the page they come back to", async () => {
    const refused = await signIn('openai', (page) => ({
      error: 'access_denied',
      state: stateOf(page),
    }))
    expect(refused.landed).toEqual({
      provider: { id: 'openai', name: 'OpenAI' },
      end: { type: 'failed', code: 'refused', reason: 'You did not allow Wica to use ChatGPT.' },
    })
    expect(await connectionOf('openai')).toBeNull()
  })

  test('a ChatGPT sign-in is refused on a Wica whose own address is public, whatever host the request names', async () => {
    // A hosted Wica reached on 127.0.0.1, as a request that writes that host would make it look.
    const hosted = await startSinglePersonWica(() => reply('Done.'), {
      secrets: true,
      models: { fetch: net.fetch, ways: ['chatgpt-plan'] },
      ownAddress: 'https://wica.example',
    })
    const cookie = await hosted.launch()
    await hosted.ports.orgs.forgetInstanceAdmin('local')
    const response = await fetch(`${hosted.url}/api/models/access/person/openai/sign-in`, {
      method: 'POST',
      headers: { cookie },
    })
    // The events until the sign-in fails or opens the provider's page, where it would wait.
    let said = ''
    const reader = (response.body as ReadableStream<Uint8Array>).getReader()
    const decoder = new TextDecoder()
    while (!/"type":"(failed|open)"/.test(said)) {
      const read = await reader.read()
      if (read.done) break
      said += decoder.decode(read.value)
    }
    await reader.cancel()
    expect(said).toContain('only on a Wica that runs on your own computer')
    expect(said).not.toContain('auth.openai.com')
    await hosted.settle()
    await hosted.stop()
  })

  test('the page the browser comes back to takes only the state of a sign-in that waits', async () => {
    for (const query of ['code=x&state=nothing', 'code=x&state=sign-in1.x', 'code=x']) {
      // The interface's page learns that no sign-in has this state.
      expect(await comeBack(`${wica.url}/api/models/sign-ins/callback?${query}`)).toBeNull()
    }
  })

  test('a forged state that names a waiting sign-in never takes its place, and the real answer wins', async () => {
    let forged = ''
    const { events } = await signIn(
      'openrouter',
      (opened) => ({ code: 'or-code', state: stateOf(opened) }),
      undefined,
      async (opened) => {
        // The sign-in's name, from the provider's page, with a secret part someone made up.
        const named = stateOf(opened).slice(0, stateOf(opened).lastIndexOf('.'))
        const landed = await comeBack(
          `${wica.url}/api/models/sign-ins/callback?code=forged&state=${named}.forged`,
        )
        forged = landed === null ? 'unknown' : 'found'
      },
    )
    expect(forged).toBe('unknown')
    expect(events.at(-1)).toMatchObject({ type: 'done' })
    const codes = net
      .to('POST', 'https://openrouter.ai/api/v1/auth/keys')
      .map((s) => (JSON.parse(s.body) as { code: string }).code)
    expect(codes).not.toContain('forged')
    value(await client.disconnectModel('openrouter'))
  })

  test("a sign-in still waits when the person stays longer on the provider's page than the server lets a quiet connection live", async () => {
    // Bun closes a connection that stays quiet for 10 seconds, which ended the sign-in before
    // the browser came back.
    const { events } = await signIn(
      'openrouter',
      (opened) => ({ code: 'or-code', state: stateOf(opened) }),
      undefined,
      () => Bun.sleep(12_000),
    )
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      provider: { id: 'openrouter', connection: { kind: 'sign-in' } },
    })
    value(await client.disconnectModel('openrouter'))
  }, 30_000)

  test("OpenRouter's sign-in gives a key that Wica keeps as a sign-in, whose models the composer offers", async () => {
    const { events, page } = await signIn('openrouter', (opened) => ({
      code: 'or-code',
      state: stateOf(opened),
    }))
    expect(`${page.origin}${page.pathname}`).toBe('https://openrouter.ai/auth')
    expect(page.searchParams.get('code_challenge_method')).toBe('S256')
    expect(page.searchParams.get('callback_url')).toBe(`${wica.url}/api/models/sign-ins/callback`)
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      warning: null,
      provider: { id: 'openrouter', connection: { kind: 'sign-in' } },
    })
    const exchanged = JSON.parse(
      net.to('POST', 'https://openrouter.ai/api/v1/auth/keys').at(-1)?.body ?? '{}',
    ) as Record<string, string>
    expect(exchanged).toMatchObject({ code: 'or-code', code_challenge_method: 'S256' })
    const offered = value(await client.models()).models.find(
      (m) => m.id === 'openrouter/moonshot/kimi-k3',
    )
    expect(offered).toMatchObject({ name: 'Kimi K3', contextSize: 262_144, access: 'person' })
    expect(
      net.to('GET', 'https://openrouter.ai/api/v1/models').at(-1)?.headers.get('authorization'),
    ).toBe('Bearer sk-or-signed-in')
    value(await client.disconnectModel('openrouter'))
  })

  test("an organization's admin connects its access, which stays the organization's; a member may not", async () => {
    const ada = await adaId()
    await wica.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'owner' }))
    const acme: ModelAccessOwner = { kind: 'organization', id: 'acme' }
    value(await client.connectModelKey('openai', { key: 'acme-key' }, acme))
    expect((await connectionOf('openai', acme))?.kind).toBe('key')
    expect(await connectionOf('openai')).toBeNull()
    // An agent spending for the organization reaches the model; the person alone does not.
    const terra = 'openai/gpt-6.1-terra'
    expect(value(await client.models('acme')).models.some((m) => m.id === terra)).toBe(true)
    expect(value(await client.models()).models.some((m) => m.id === terra)).toBe(false)

    await wica.ports.auth.people.create({ id: 'olga', name: 'Olga', at: new Date() })
    value(await wica.ports.orgs.setMember('acme', { personId: 'olga', role: 'owner' }))
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'member' }))
    expect(tagOf(await client.connectModelKey('openai', { key: 'x' }, acme))).toBe('Forbidden')
    expect(tagOf(await client.disconnectModel('openai', acme))).toBe('Forbidden')
    expect(tagOf(await client.signInModel('openrouter', acme))).toBe('Forbidden')
    expect(
      tagOf(
        await client.addModelServer(
          { name: 'Llama', baseUrl: 'http://llama.test:8080/v1', api: 'chat-completions' },
          acme,
        ),
      ),
    ).toBe('Forbidden')
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'admin' }))
    value(await client.disconnectModel('openai', acme))
  })

  test('a sign-in whose person lost the right to manage that level meanwhile keeps nothing', async () => {
    const ada = await adaId()
    const acme: ModelAccessOwner = { kind: 'organization', id: 'acme' }
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'admin' }))
    const { events } = await signIn(
      'openrouter',
      (page) => ({ code: 'or-code', state: stateOf(page) }),
      acme,
      () => wica.ports.orgs.setMember('acme', { personId: ada, role: 'member' }),
    )
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'forbidden' })
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'admin' }))
    expect(await connectionOf('openrouter', acme)).toBeNull()
  })

  test("the instance's admin connects the instance's access, which serves a person with none", async () => {
    const instance: ModelAccessOwner = { kind: 'instance' }
    const ada = await adaId()
    expect(tagOf(await client.connectModelKey('openai', { key: 'x' }, instance))).toBe('Forbidden')
    value(await wica.ports.orgs.setInstanceAdmin(ada, true))
    value(await client.connectModelKey('openai', { key: 'instance-key' }, instance))
    value(await wica.ports.orgs.forgetInstanceAdmin(ada))
    expect(await connectionOf('openai')).toBeNull()
    const offered = value(await client.models()).models.find((m) => m.id === 'openai/gpt-6.1-terra')
    expect(offered?.access).toBe('instance')
    value(await wica.ports.orgs.setInstanceAdmin(ada, true))
    value(await client.disconnectModel('openai', instance))
    value(await wica.ports.orgs.forgetInstanceAdmin(ada))
  })

  test('a model server a person adds offers the models it lists, sized as it says, until it is removed', async () => {
    const added = value(
      await client.addModelServer({
        name: 'Llama at home',
        baseUrl: 'http://llama.test:8080/v1/',
        api: 'chat-completions',
        key: 'llama-key',
      }),
    )
    expect(added).toMatchObject({
      name: 'Llama at home',
      baseUrl: 'http://llama.test:8080/v1',
      api: 'chat-completions',
      machine: null,
      key: true,
    })
    expect(added.id).toMatch(/^server-/)
    expect(value(await client.modelAccess()).servers).toEqual([added])
    const offered = value(await client.models()).models.find((m) => m.provider.id === added.id)
    expect(offered).toEqual({
      id: `${added.id}/qwen3-coder`,
      name: 'qwen3-coder',
      provider: { id: added.id, name: 'Llama at home', logo: null },
      reasoningLevels: [],
      contextSize: 65_536,
      access: 'person',
    })
    value(await client.removeModelServer(added.id))
    expect(value(await client.modelAccess()).servers).toEqual([])
    expect(value(await client.models()).models.some((m) => m.provider.id === added.id)).toBe(false)
    expect(tagOf(await client.removeModelServer(added.id))).toBe('UnknownServer')
  })

  test('a model server is kept only once it answered with the key it was given, at an address it can be', async () => {
    const add = (baseUrl: string, key?: string) =>
      client.addModelServer({
        name: 'Llama',
        baseUrl,
        api: 'chat-completions',
        ...(key === undefined ? {} : { key }),
      })
    expect(tagOf(await add('http://llama.test:8080/v1', 'wrong'))).toBe('KeyRefused')
    expect(tagOf(await add('http://nowhere.test/v1'))).toBe('ProviderUnreachable')
    expect(tagOf(await add('ftp://llama.test/v1'))).toBe('InvalidRequest')
    expect(tagOf(await add('http://user:pass@llama.test/v1'))).toBe('InvalidRequest')
    // This server reaches no machine, so a server behind one is refused.
    expect(
      tagOf(
        await client.addModelServer({
          name: 'Llama',
          baseUrl: 'http://100.80.210.91:8080/v1',
          api: 'chat-completions',
          machine: 'laptop',
        }),
      ),
    ).toBe('InvalidRequest')
    expect(value(await client.modelAccess()).servers).toEqual([])
  })

  test('a message names its model among those the access reaches, and the agent keeps it', async () => {
    const agent = value(await client.createAgent({ name: 'Helper' }))
    expect(agent.model).toBeNull()
    const text = [{ type: 'text' as const, text: 'Ask me something.' }]
    value(await client.send(agent.id, { parts: text, model: 'test/questions' }))
    await wica.settle()
    expect(value(await client.agent(agent.id)).model).toBe('test/questions')
    const refused = await client.send(agent.id, { parts: text, model: 'openai/gpt-6.1-terra' })
    expect(tagOf(refused)).toBe('NotOffered')
    expect(tagOf(await client.send(agent.id, { parts: text, model: 'no slash' }))).toBe(
      'InvalidRequest',
    )
  })

  test('an edited message names its model too, and the conversation keeps it', async () => {
    const started = value(await client.startConversation('Edits'))
    const text = [{ type: 'text' as const, text: 'Hello.' }]
    value(await client.send(started.id, { parts: text }))
    await wica.settle()
    const original = client.conversation(started.id)
    await original.preload()
    const message = original.toArray.find((row) => row.item.kind === 'message')
    const itemId = message?.id ?? ''
    const refused = await client.edit(started.id, {
      itemId,
      parts: text,
      model: 'openai/gpt-6.1-terra',
    })
    expect(tagOf(refused)).toBe('NotOffered')
    const rewritten = value(
      await client.edit(started.id, { itemId, parts: text, model: 'test/questions' }),
    )
    await wica.settle()
    expect(rewritten.id).toBe(started.id)
    expect(value(await client.conversationInfo(started.id)).model).toBe('test/questions')
  })

  test('a provider Wica does not offer is refused', async () => {
    expect(tagOf(await client.connectModelKey('nowhere', { key: 'k' }))).toBe('UnknownProvider')
    expect(tagOf(await client.connectModelKey('opencode-go', { key: 'k' }))).toBe('UnknownProvider')
    expect(tagOf(await client.signInModel('test'))).toBe('UnknownProvider')
    expect(tagOf(await client.signInModel('anthropic'))).toBe('UnknownProvider')
    expect(tagOf(await client.disconnectModel('nowhere'))).toBe('UnknownProvider')
  })
})
