// A key is checked with one call to its provider before Wica keeps it (ADR 0022): a key the
// provider accepts is kept, a key it refuses is not, and a provider out of reach keeps nothing.
// The provider is pi-ai's own DeepSeek, which speaks OpenAI's chat completions, behind a fake
// `fetch`: the requests pi-ai builds and the answers it reads are the real ones, only the network
// is not.

import { expect, test } from 'bun:test'
import type { Provider } from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import { createModelAccess } from '../../src/models/access.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { databases } from '../storage.ts'

const deepseek = builtinProviders().find((p) => p.id === 'deepseek') as Provider
const ada = { kind: 'person', personId: 'ada' } as const

/** A chat completion of one word, streamed as OpenAI's API streams it. */
const completion = () =>
  new Response(
    [
      `data: ${JSON.stringify({
        id: 'c1',
        object: 'chat.completion.chunk',
        created: 0,
        model: 'm',
        choices: [{ index: 0, delta: { role: 'assistant', content: 'Hi' }, finish_reason: null }],
      })}`,
      `data: ${JSON.stringify({
        id: 'c1',
        object: 'chat.completion.chunk',
        created: 0,
        model: 'm',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })}`,
      'data: [DONE]',
      '',
    ].join('\n\n'),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  )

type Sent = { readonly url: string; readonly authorization: string | null }

/** A provider that answers each request with `answer`, and records what it was sent. */
async function setUp(answer: () => Response | Promise<Response>) {
  const sent: Sent[] = []
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    sent.push({ url: request.url, authorization: request.headers.get('authorization') })
    return answer()
  }) as typeof globalThis.fetch
  const { db, close } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const access = createModelAccess({
    store: ports.models,
    authorization: ports.authorization,
    providers: [deepseek],
    now: () => new Date(),
    newId: () => 'sign-in',
    secrets,
    fetch,
  })
  const connection = async () => {
    const view = await access.access(ada)
    return view.ok ? view.value.providers.find((p) => p.id === 'deepseek')?.connection : 'failed'
  }
  return { access, sent, connection, close }
}

test('a key the provider accepts is kept, after one call that carries it', async () => {
  const t = await setUp(completion)
  const connected = await t.access.connectKey(ada, 'deepseek', 'sk-good')
  expect(connected.ok).toBe(true)
  expect(t.sent).toEqual([
    { url: 'https://api.deepseek.com/chat/completions', authorization: 'Bearer sk-good' },
  ])
  expect(await t.connection()).toMatchObject({ kind: 'key' })
  await t.close()
})

test('a key the provider refuses is not kept, and the refusal says why', async () => {
  for (const status of [401, 403, 400]) {
    const t = await setUp(
      () =>
        new Response(JSON.stringify({ error: { message: 'Authentication Fails' } }), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const connected = await t.access.connectKey(ada, 'deepseek', 'sk-wrong')
    expect(connected.ok ? 'ok' : connected.failure).toMatchObject({
      _tag: 'KeyRefused',
      provider: 'deepseek',
    })
    // One call, with no retry.
    expect(t.sent).toHaveLength(1)
    expect(await t.connection()).toBeNull()
    await t.close()
  }
})

test('a key the provider only rate-limits is kept, since the provider knew it', async () => {
  const t = await setUp(() => new Response('slow down', { status: 429 }))
  const connected = await t.access.connectKey(ada, 'deepseek', 'sk-busy')
  expect(connected.ok).toBe(true)
  expect(t.sent).toHaveLength(1)
  await t.close()
})

test('a provider out of reach, or failing on its side, keeps nothing', async () => {
  for (const answer of [
    () => Promise.reject(new TypeError('fetch failed')),
    () => new Response('down', { status: 503 }),
  ]) {
    const t = await setUp(answer)
    const connected = await t.access.connectKey(ada, 'deepseek', 'sk-maybe')
    expect(connected.ok ? 'ok' : connected.failure._tag).toBe('ProviderUnreachable')
    expect(t.sent).toHaveLength(1)
    expect(await t.connection()).toBeNull()
    await t.close()
  }
})

test("a key the provider takes is kept with a warning when only the checked model is out of the account's reach", async () => {
  // Bedrock answers 403 for a model the account has not turned on, Azure 404 for a deployment it
  // does not have: the key itself was accepted.
  for (const [status, message] of [
    [403, "You don't have access to the model with the specified model ID."],
    [404, 'The API deployment for this resource does not exist.'],
    [400, 'deepseek-chat is not a valid model ID'],
  ] as const) {
    const t = await setUp(
      () =>
        new Response(JSON.stringify({ error: { message } }), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const connected = await t.access.connectKey(ada, 'deepseek', 'sk-limited')
    if (!connected.ok) throw new Error(JSON.stringify(connected.failure))
    expect(connected.value.warning).toContain(message)
    expect(await t.connection()).toMatchObject({ kind: 'key' })
    await t.close()
  }
})

test('a refusal that names the credential refuses the key, whatever its status', async () => {
  for (const [status, message] of [
    [403, 'The security token included in the request is invalid.'],
    [400, 'API key not valid. Please pass a valid API key.'],
    [404, 'Invalid credentials'],
  ] as const) {
    const t = await setUp(
      () =>
        new Response(JSON.stringify({ error: { message } }), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const connected = await t.access.connectKey(ada, 'deepseek', 'sk-wrong')
    expect(connected.ok ? 'ok' : connected.failure._tag).toBe('KeyRefused')
    expect(await t.connection()).toBeNull()
    await t.close()
  }
})
