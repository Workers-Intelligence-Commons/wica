// The Durable Object of a person, over a storage that holds only its keys: it builds the person's agents
// once, however many requests arrive while the first build runs.

import { expect, mock, test } from 'bun:test'

mock.module('drizzle-orm/durable-sqlite/migrator', () => ({ migrate: async () => undefined }))
mock.module('drizzle-orm/durable-sqlite', () => ({ drizzle: () => ({}) }))

const { default: worker, PersonObject } = await import('../../src/worker/worker.ts')

const later = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 5))

const request = () =>
  new Request('https://wica.example.org/health/live', { headers: { 'x-wica-person': 'ada' } })

/** A Durable Object's state, whose storage answers each read after a turn of the event loop. */
function fakeState() {
  const reads: string[] = []
  const stored = new Map<string, unknown>()
  return {
    reads,
    blockConcurrencyWhile: async (run: () => Promise<unknown>) => run(),
    // The work that outlives a request reads Wica's database, which this test does not hold;
    // a Durable Object's `waitUntil` only logs the work that fails.
    waitUntil: (work: Promise<unknown>) => void work.catch(() => undefined),
    storage: {
      get: (key: string) => {
        reads.push(key)
        return later(stored.get(key))
      },
      put: async (key: string, value: unknown) => void stored.set(key, value),
      setAlarm: async () => undefined,
      deleteAlarm: async () => undefined,
    },
  }
}

const env = {
  DB: {},
  PEOPLE: {},
  FILES: {},
  WICA_URL: 'https://wica.example.org',
  WICA_MASTER_KEY: btoa('k'.repeat(32)),
  WICA_ACCOUNTS_SECRET: 'a'.repeat(32),
}

test('builds the agents of the person once for requests that arrive together', async () => {
  const state = fakeState()
  const object = new PersonObject(state as never, env as never)
  // The health answers without storage, so only the build reads the object's storage.
  await Promise.all([object.fetch(request()), object.fetch(request())])
  expect(state.reads).toEqual(['person'])
})

test('answers nothing without the bucket of the files, and names what is missing', async () => {
  const { FILES: _, ...without } = env
  const object = new PersonObject(fakeState() as never, without as never)
  await expect(object.fetch(request())).rejects.toThrow('bind it as FILES in r2_buckets')
  const context = { waitUntil: () => undefined }
  await expect(
    (async () =>
      worker.fetch(
        new Request('https://wica.example.org/health'),
        without as never,
        context as never,
      ))(),
  ).rejects.toThrow('bind it as FILES in r2_buckets')
})

test('tells every wrong variable at once, with the missing bucket', async () => {
  const wrong = { DB: {}, PEOPLE: {}, WICA_URL: 'wica.example.org', WICA_GITHUB_CLIENT_ID: 'x' }
  const object = new PersonObject(fakeState() as never, wrong as never)
  const told = await object.fetch(request()).then(
    () => '',
    (cause: unknown) => String(cause),
  )
  for (const name of ['WICA_URL', 'WICA_MASTER_KEY', 'WICA_GITHUB_CLIENT_SECRET', 'FILES'])
    expect(told).toContain(name)
})
