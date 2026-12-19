// The providers a deployment offers (ADR 0050): in the order people prefer them, with the ways a
// provider opens only to a kind of application off until the deployment's settings turn them on,
// and Anthropic's linked billing only on the official instance.

import { expect, test } from 'bun:test'
import { offeredProviders } from '../../src/models/providers.ts'
import { chatgptSignIn, loopbackRedirect } from '../../src/models/sign-ins/chatgpt.ts'
import { linkedBillingSetting, modelWaysSetting } from '../../src/platform/settings.ts'

const fetchNothing = (() => Promise.reject(new TypeError('no network'))) as unknown as typeof fetch
const now = () => new Date()

const listed = (ways: Parameters<typeof offeredProviders>[0]['ways']) =>
  offeredProviders({ ways, fetch: fetchNothing, now }).map((p) => ({
    id: p.provider.id,
    signIn: p.signIn?.way ?? null,
    conditions: p.conditionsMet,
  }))

test('by default, every provider takes a key, OpenRouter a sign-in, and no conditioned way is offered', () => {
  expect(listed({})).toEqual([
    { id: 'openai', signIn: null, conditions: [] },
    { id: 'anthropic', signIn: null, conditions: [] },
    { id: 'google', signIn: null, conditions: [] },
    { id: 'xai', signIn: null, conditions: [] },
    { id: 'mistral', signIn: null, conditions: [] },
    { id: 'openrouter', signIn: 'api-key', conditions: [] },
  ])
})

test('the ways a deployment turns on take their place in the order, with their condition met', () => {
  const app = { clientId: 'clid', clientAssertion: async () => 'a', operatorToken: async () => 't' }
  expect(listed({ chatgptPlan: true, opencodeGo: true, linkedBilling: app })).toEqual([
    { id: 'openai', signIn: 'chatgpt-plan', conditions: ['open-source-where-its-user-is'] },
    { id: 'anthropic', signIn: 'linked-billing', conditions: [] },
    { id: 'google', signIn: null, conditions: [] },
    { id: 'xai', signIn: null, conditions: [] },
    { id: 'mistral', signIn: null, conditions: [] },
    { id: 'opencode-go', signIn: null, conditions: ['coding-agent'] },
    { id: 'openrouter', signIn: 'api-key', conditions: [] },
  ])
})

test("the deployment's settings turn the conditioned ways on, and only with a clear yes or no", () => {
  expect(modelWaysSetting({})).toEqual({})
  expect(
    modelWaysSetting({ WICA_OFFER_CHATGPT_PLAN: '', WICA_OFFER_OPENCODE_GO: 'false' }),
  ).toEqual({})
  expect(
    modelWaysSetting({ WICA_OFFER_CHATGPT_PLAN: 'true', WICA_OFFER_OPENCODE_GO: '1' }),
  ).toEqual({ chatgptPlan: true, opencodeGo: true })
  expect(() => modelWaysSetting({ WICA_OFFER_OPENCODE_GO: 'yes' })).toThrow(
    'WICA_OFFER_OPENCODE_GO must be true or false',
  )
})

test("linked billing is the official instance's, set as a whole", async () => {
  const files: Record<string, string> = { '/run/assertion': 'jwt-a\n', '/run/identity': 'jwt-i' }
  const options = (kind: 'official' | 'self-hosted') => ({
    instance:
      kind === 'official'
        ? ({
            kind,
            texts: [],
            contribution: { id: 'c', version: '1', title: 'C', body: 'C' },
          } as const)
        : ({ kind } as const),
    readFile: async (path: string) => files[path] ?? '',
    fetch: fetchNothing,
    now,
  })
  const settings = {
    WICA_ANTHROPIC_CLIENT_ID: 'clid_wica',
    WICA_ANTHROPIC_CLIENT_ASSERTION_FILE: '/run/assertion',
    WICA_ANTHROPIC_IDENTITY_TOKEN_FILE: '/run/identity',
    WICA_ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_1',
    WICA_ANTHROPIC_ORGANIZATION_ID: 'org',
    WICA_ANTHROPIC_SERVICE_ACCOUNT_ID: 'svac_1',
  }
  expect(linkedBillingSetting({}, options('official'))).toBeNull()
  expect(() => linkedBillingSetting(settings, options('self-hosted'))).toThrow('official instance')
  expect(() =>
    linkedBillingSetting({ WICA_ANTHROPIC_CLIENT_ID: 'clid_wica' }, options('official')),
  ).toThrow('must be set with the others')
  const app = linkedBillingSetting(settings, options('official'))
  expect(app?.clientId).toBe('clid_wica')
  // The assertion is read at each use, as the identity provider rotates it.
  expect(await app?.clientAssertion()).toBe('jwt-a')
})

test("ChatGPT sends the browser back only to Wica on the person's own computer, as 127.0.0.1 on the path OpenAI's own client uses", async () => {
  expect(loopbackRedirect('http://localhost:4321/api/models/sign-ins/callback')).toBe(
    'http://127.0.0.1:4321/auth/callback',
  )
  expect(loopbackRedirect('https://wica.example/api/models/sign-ins/callback')).toBeNull()
  const flow = chatgptSignIn({ fetch: fetchNothing, now })
  const started = await flow.start({
    owner: { kind: 'person', personId: 'ada' },
    redirectUrl: 'https://wica.example/api/models/sign-ins/callback',
    state: 's',
    existing: null,
    installationId: '00000000-0000-4000-8000-000000000000',
  })
  expect(started.ok ? 'started' : started.failure.reason).toContain('your own computer')
})
