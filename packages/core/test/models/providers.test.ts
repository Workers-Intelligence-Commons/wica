// The providers a deployment offers (ADR 0050): in the order people prefer them, with the ways a
// provider opens only to a kind of application off until an administrator turns them on,
// and Anthropic's linked billing only on the official instance.

import { expect, test } from 'bun:test'
import { chatgptSignIn, loopbackRedirect } from '../../src/models/adapters/chatgpt/sign-in.ts'
import type { LinkedBillingApp } from '../../src/models/adapters/linked-billing/sign-in.ts'
import { instanceAt, linkedBillingApp } from '../../src/platform/official.ts'
import { offeredProviders } from '../../src/platform/providers.ts'
import type { ProvidersSetting } from '../../src/settings/port.ts'
import { waysOn } from '../fixtures/settings.ts'

const fetchNothing = (() => Promise.reject(new TypeError('no network'))) as unknown as typeof fetch
const now = () => new Date()

const listed = (setting: ProvidersSetting, linkedBilling: LinkedBillingApp | null = null) =>
  offeredProviders({ setting, linkedBilling, fetch: fetchNothing, now }).map((p) => ({
    id: p.provider.id,
    signIn: p.signIn?.way ?? null,
    conditions: p.conditionsMet,
  }))

test('by default, every provider takes a key, OpenRouter a sign-in, and no conditioned way is offered', () => {
  expect(listed(waysOn())).toEqual([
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
  expect(listed(waysOn(['chatgpt-plan', 'opencode-go']), app)).toEqual([
    { id: 'openai', signIn: 'chatgpt-plan', conditions: ['open-source-where-its-user-is'] },
    { id: 'anthropic', signIn: 'linked-billing', conditions: [] },
    { id: 'google', signIn: null, conditions: [] },
    { id: 'xai', signIn: null, conditions: [] },
    { id: 'mistral', signIn: null, conditions: [] },
    { id: 'opencode-go', signIn: null, conditions: ['coding-agent'] },
    { id: 'openrouter', signIn: 'api-key', conditions: [] },
  ])
})

test('a provider left out is offered no more, and the others stay in their order', () => {
  const left = listed({ off: ['google', 'openrouter'], ways: ['opencode-go'] })
  expect(left.map(({ id }) => id)).toEqual(['openai', 'anthropic', 'xai', 'mistral', 'opencode-go'])
})

test('linked billing is only for the official instance, and reads its assertion at each use', async () => {
  expect(instanceAt('https://wica.example.org')).toEqual({ kind: 'self-hosted' })
  expect(instanceAt('https://api.wica.app').kind).toBe('official')
  let assertion = 'jwt-a\n'
  const app = linkedBillingApp({ readFile: async () => assertion, fetch: fetchNothing, now })({
    clientId: 'clid_wica',
    federationRuleId: 'fdrl_1',
    organizationId: 'org',
    serviceAccountId: 'svac_1',
  })
  expect(app.clientId).toBe('clid_wica')
  expect(await app.clientAssertion()).toBe('jwt-a')
  assertion = 'jwt-b\n'
  expect(await app.clientAssertion()).toBe('jwt-b')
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
