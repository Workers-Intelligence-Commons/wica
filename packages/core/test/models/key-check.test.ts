// A key is checked with one call to its provider before Wica keeps it (ADR 0022, 0050): a key the
// provider accepts is kept, a key it refuses is not, and a provider out of reach keeps nothing.
// The provider is OpenAI as the multi-provider adapter describes it, behind a fake network.

import { uncounted } from '../fixtures/uncounted.ts'
import { expect, test } from 'bun:test'
import { createModelAccess } from '../../src/models/access.ts'
import { offeredProviders } from '../../src/platform/providers.ts'
import { waysOn } from '../fixtures/settings.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { peopled } from '../storage.ts'
import { fakeNet, json, type Route } from './fake-net.ts'

const ada = { kind: 'person', personId: 'ada' } as const
const MODELS = 'https://api.openai.com/v1/models'

/** OpenAI, whose list of models answers with `answer`. */
async function setUp(answer: Route) {
  const net = fakeNet({ [`GET ${MODELS}`]: answer })
  const { db, close } = await peopled.sqlite()
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const access = createModelAccess({
    meter: uncounted,
    store: ports.models,
    authorization: ports.authorization,
    providers: () =>
      offeredProviders({ setting: waysOn(), fetch: net.fetch, now: () => new Date() }),
    now: () => new Date(),
    newId: () => 'sign-in',
    secrets,
    fetch: net.fetch,
  })
  const connection = async () => {
    const view = await access.access(ada)
    return view.ok ? view.value.providers.find((p) => p.id === 'openai')?.connection : 'failed'
  }
  return { access, net, connection, close }
}

test('a key the provider accepts is kept, after one call that carries it', async () => {
  const t = await setUp(() => json({ data: [{ id: 'gpt-6.1-terra' }] }))
  const connected = await t.access.connectKey(ada, 'openai', 'sk-good')
  expect(connected.ok).toBe(true)
  expect(t.net.sent.map((s) => [s.url.href, s.headers.get('authorization')])).toEqual([
    [MODELS, 'Bearer sk-good'],
  ])
  expect(await t.connection()).toMatchObject({ kind: 'key' })
  await t.close()
})

test("a key the provider refuses is not kept, and the refusal says so in Wica's words", async () => {
  for (const status of [401, 403, 400]) {
    const t = await setUp(() => json({ error: { message: 'Incorrect API key provided.' } }, status))
    const connected = await t.access.connectKey(ada, 'openai', 'sk-wrong')
    expect(connected.ok ? 'ok' : connected.failure).toMatchObject({
      _tag: 'KeyRefused',
      provider: 'openai',
      reason: `OpenAI refused this key, with the error ${status}.`,
    })
    // One call, with no retry.
    expect(t.net.sent).toHaveLength(1)
    expect(await t.connection()).toBeNull()
    await t.close()
  }
})

test('a key the provider only rate-limits is kept, since the provider knew it', async () => {
  const t = await setUp(() => new Response('slow down', { status: 429 }))
  const connected = await t.access.connectKey(ada, 'openai', 'sk-busy')
  expect(connected.ok).toBe(true)
  expect(t.net.sent).toHaveLength(1)
  await t.close()
})

test('a provider out of reach, or failing on its side, keeps nothing', async () => {
  for (const answer of [
    () => Promise.reject(new TypeError('fetch failed')),
    () => new Response('down', { status: 503 }),
  ]) {
    const t = await setUp(answer)
    const connected = await t.access.connectKey(ada, 'openai', 'sk-maybe')
    expect(connected.ok ? 'ok' : connected.failure._tag).toBe('ProviderUnreachable')
    expect(t.net.sent).toHaveLength(1)
    expect(await t.connection()).toBeNull()
    await t.close()
  }
})

test('a key takes no setting besides itself, and a provider not offered takes no key', async () => {
  const t = await setUp(() => json({ data: [] }))
  const set = await t.access.connectKey(ada, 'openai', 'sk', { OPENAI_BASE_URL: 'http://10.0.0.1' })
  expect(set.ok ? 'ok' : set.failure).toEqual({
    _tag: 'RefusedSetting',
    provider: 'openai',
    name: 'OPENAI_BASE_URL',
  })
  // OpenCode Go is offered only where the deployment turned it on (ADR 0050).
  const go = await t.access.connectKey(ada, 'opencode-go', 'sk')
  expect(go.ok ? 'ok' : go.failure._tag).toBe('UnknownProvider')
  expect(t.net.sent).toHaveLength(0)
  await t.close()
})
