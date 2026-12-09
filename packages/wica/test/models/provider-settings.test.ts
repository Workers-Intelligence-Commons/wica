// The settings a model key carries (ADR 0022): a key's settings may only be those its provider
// takes, in the form each takes, so that a person who connects a key cannot make Wica call an
// address of its own network nor read the server's own credentials; and the calls of providers go
// through the `fetch` the platform gives them.

import { expect, test } from 'bun:test'
import type { Provider } from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import { upgradeWebSocket } from 'hono/bun'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { createModelAccess } from '../../src/models/access.ts'
import { remoteSignInsOnly } from '../../src/models/pi.ts'
import { databases } from '../storage.ts'

const pick = (id: string) => builtinProviders().find((p) => p.id === id) as Provider
const azure = pick('azure')
const azureModel = `azure/${azure.getModels()[0]?.id}`
const ada = { kind: 'person', personId: 'ada' } as const

async function setUp(modelFetch?: typeof fetch) {
  const { db, close } = await databases.sqlite()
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
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    quotas: { kind: 'none' },
    secrets,
    providers: [azure],
    ...(modelFetch ? { modelFetch } : {}),
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const access = createModelAccess({
    store: ports.models,
    authorization: ports.authorization,
    providers: [azure],
    now: () => new Date(),
    newId: () => 'sign-in',
    secrets,
    ...(modelFetch ? { fetch: modelFetch } : {}),
  })
  /** Sends a message to a new agent of Ada's on the Azure model, and waits until it is answered. */
  const call = async () => {
    const agent = await wica.agents.create('ada', { name: 'A', model: azureModel })
    if (!agent.ok) throw new Error(agent.failure._tag)
    await wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'hi' }])
    while (pending.size > 0) await Promise.all(pending)
  }
  return {
    access,
    secrets,
    call,
    close: async () => {
      await wica.close()
      await close()
    },
  }
}

/** A provider that refuses every key, at the addresses it records. */
function refusingFetch() {
  const sent: string[] = []
  const fetch = (async (input: string | URL | Request) => {
    sent.push(input instanceof Request ? input.url : String(input))
    return new Response('refused', { status: 403 })
  }) as typeof globalThis.fetch
  return { sent, fetch }
}

test('a key refuses a setting its provider does not take, or an address that is not https', async () => {
  const provider = refusingFetch()
  const t = await setUp(provider.fetch)
  for (const env of [
    { AZURE_OPENAI_BASE_URL: 'http://127.0.0.1:9/internal' },
    { AWS_PROFILE: 'default' },
    { GOOGLE_APPLICATION_CREDENTIALS: '/etc/passwd' },
    { AZURE_OPENAI_RESOURCE_NAME: 'evil.example/x' },
  ]) {
    const connected = await t.access.connectKey(ada, 'azure', 'k', env)
    expect(connected.ok ? 'ok' : connected.failure._tag).toBe('RefusedSetting')
  }
  const view = await t.access.access(ada)
  expect(view.ok && view.value.providers.find((p) => p.id === 'azure')?.connection).toBeNull()
  // Only settings the provider takes reach it, which then checks the key.
  expect(provider.sent).toEqual([])
  const fine = await t.access.connectKey(ada, 'azure', 'k', {
    AZURE_OPENAI_RESOURCE_NAME: 'my-resource',
    AZURE_OPENAI_BASE_URL: 'https://my-resource.openai.azure.com/openai/v1',
  })
  expect(fine.ok ? 'ok' : fine.failure._tag).toBe('KeyRefused')
  expect(provider.sent).toHaveLength(1)
  expect(provider.sent[0]?.startsWith('https://my-resource.openai.azure.com/openai/v1')).toBe(true)
  await t.close()
})

test('the list of providers names the values each key may carry, as the window asks for them', async () => {
  const { db, close } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const access = createModelAccess({
    store: ports.models,
    authorization: ports.authorization,
    providers: [pick('cloudflare-workers-ai'), pick('amazon-bedrock'), azure],
    now: () => new Date(),
    newId: () => 'sign-in',
  })
  const listed = await access.access(ada)
  const settings = (id: string) =>
    listed.ok ? listed.value.providers.find((p) => p.id === id)?.apiKey?.settings : undefined
  expect(settings('cloudflare-workers-ai')).toEqual([
    {
      name: 'CLOUDFLARE_ACCOUNT_ID',
      label: 'Cloudflare account ID',
      required: true,
      secret: false,
    },
  ])
  // An alias pi-ai also reads, such as AWS_DEFAULT_REGION, is not asked for.
  expect(settings('amazon-bedrock')?.map((s) => [s.name, s.required, s.secret])).toEqual([
    ['AWS_REGION', true, false],
    ['AWS_ACCESS_KEY_ID', false, false],
    ['AWS_SECRET_ACCESS_KEY', false, true],
    ['AWS_SESSION_TOKEN', false, true],
  ])
  expect(settings('azure')?.every((s) => !s.required)).toBe(true)
  await close()
})

test('a key stored with a setting it may not carry is never used, so its address gets no call', async () => {
  const hits: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      hits.push(request.url)
      return new Response('no', { status: 500 })
    },
  })
  const t = await setUp()
  // As a key connected before settings were checked holds it.
  const written = await t.secrets.write(
    { owner: ada, name: 'model:azure' },
    { kind: 'key', key: 'k', env: { AZURE_OPENAI_BASE_URL: `http://127.0.0.1:${server.port}/x` } },
  )
  expect(written.ok).toBe(true)
  await t.call()
  expect(hits).toEqual([])
  await server.stop(true)
  await t.close()
})

test("a provider's calls, and the check of a key, go through the fetch the platform gives model calls", async () => {
  const { sent, fetch } = refusingFetch()
  const t = await setUp(fetch)
  const env = { AZURE_OPENAI_BASE_URL: 'https://deployment.example/openai/v1' }
  const connected = await t.access.connectKey(ada, 'azure', 'k', env)
  expect(connected.ok ? 'ok' : connected.failure._tag).toBe('KeyRefused')
  expect(sent).toHaveLength(1)
  // As a key the provider accepted when it was connected, and refuses now.
  const written = await t.secrets.write(
    { owner: ada, name: 'model:azure' },
    { kind: 'key', key: 'k', env },
  )
  expect(written.ok).toBe(true)
  await t.call()
  expect(sent.length).toBeGreaterThan(0)
  expect(sent.every((url) => url.startsWith('https://deployment.example/openai/v1'))).toBe(true)
  await t.close()
})

test("only the sign-ins that work from Wica's server are offered, and every provider keeps its key", async () => {
  const { db, close } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const access = createModelAccess({
    store: ports.models,
    authorization: ports.authorization,
    providers: remoteSignInsOnly(builtinProviders()),
    now: () => new Date(),
    newId: () => 'sign-in',
  })
  const listed = await access.access(ada)
  if (!listed.ok) throw new Error(listed.failure._tag)
  const signIns = listed.value.providers.filter((p) => p.signIn !== null).map((p) => p.id)
  // Read from pi-ai 1.8: Anthropic's sign-in offers a code to paste, the others a device code.
  // ChatGPT's sign-in of `openai`, and OpenRouter's, wait for the browser on a port of the server.
  expect(signIns.toSorted()).toEqual(
    [
      'anthropic',
      'github-copilot',
      'kimi-coding',
      'meta',
      'openai-codex',
      'radius',
      'xai',
    ].toSorted(),
  )
  const openai = listed.value.providers.find((p) => p.id === 'openai')
  expect(openai?.apiKey).not.toBeNull()
  const refused = await access.signIn(
    ada,
    'openai',
    'ada',
    new AbortController().signal,
    async () => true,
  )
  expect(refused.ok ? 'ok' : refused.failure._tag).toBe('UnknownProvider')
  await close()
})
