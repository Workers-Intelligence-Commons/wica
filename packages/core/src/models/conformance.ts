import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresModelAccessStore } from './adapters/postgres/store.ts'
import { sqliteModelAccessStore } from './adapters/sqlite/store.ts'
import type {
  ModelAccessStore,
  ModelServer,
  PendingModelSignIn,
  ProviderSignIn,
  SignInContext,
} from './port.ts'

type OpenStore = () => Promise<{ store: ModelAccessStore; close: () => Promise<void> }>

const t = (minute: number) => new Date(Date.UTC(2026, 11, 8, 10, minute, 0, 123))

const signIn = (id: string, expiresMinute = 10): PendingModelSignIn => ({
  id,
  ownerKey: 'person:ada',
  provider: 'anthropic',
  personId: 'ada',
  createdAt: t(0),
  expiresAt: t(expiresMinute),
})

const server = (id: string, ownerKey = 'person:ada', minute = 0): ModelServer => ({
  id,
  ownerKey,
  name: 'Llama on the desk',
  baseUrl: 'http://100.80.210.91:8080/v1',
  api: 'chat-completions',
  machineId: 'laptop',
  createdAt: t(minute),
})

/** Runs the behavior `ModelAccessStore` promises against every adapter of the port. */
export function modelAccessStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresModelAccessStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteModelAccessStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteModelAccessStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`ModelAccessStore on ${name}`, () => {
      test('keeps a sign-in until it expires or is closed', async () => {
        const { store, close } = await open()
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: null })
        await store.openSignIn(signIn('s1'))
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: signIn('s1') })
        expect(await store.signIn('s1', t(10))).toEqual({ ok: true, value: null })
        await store.openSignIn(signIn('s2'))
        await store.closeSignIn('s2')
        expect(await store.signIn('s2', t(1))).toEqual({ ok: true, value: null })
        await close()
      })

      test("takes the starter's answer once, and only while the sign-in waits for one", async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1'))
        expect(await store.reply('s1', 'ada', 'too early', t(1))).toEqual({
          ok: true,
          value: false,
        })
        await store.ask('s1')
        expect(await store.takeAnswer('s1')).toEqual({ ok: true, value: null })
        expect(await store.reply('s1', 'bob', 'not mine', t(1))).toEqual({ ok: true, value: false })
        expect(await store.reply('s1', 'ada', 'code#state', t(1))).toEqual({
          ok: true,
          value: true,
        })
        // The answer was given: a second one waits for the next prompt.
        expect(await store.reply('s1', 'ada', 'again', t(1))).toEqual({ ok: true, value: false })
        const taken = await Promise.all([store.takeAnswer('s1'), store.takeAnswer('s1')])
        expect(taken.map((r) => (r.ok ? r.value : 'failed')).toSorted()).toEqual([
          'code#state',
          null,
        ])
        expect(await store.takeAnswer('s1')).toEqual({ ok: true, value: null })
        await close()
      })

      test('a new prompt drops the answer given to the one before', async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1'))
        await store.ask('s1')
        await store.reply('s1', 'ada', 'first', t(1))
        await store.ask('s1')
        expect(await store.takeAnswer('s1')).toEqual({ ok: true, value: null })
        await close()
      })

      test('keeps how a sign-in ended until it expires, and takes no answer once it ended', async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1'))
        await store.ask('s1')
        expect(await store.signInEnd('s1', t(1))).toEqual({ ok: true, value: null })
        expect(await store.endSignIn('s1', '{"type":"done"}')).toEqual({
          ok: true,
          value: undefined,
        })
        expect(await store.signInEnd('s1', t(1))).toEqual({ ok: true, value: '{"type":"done"}' })
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: signIn('s1') })
        expect(await store.reply('s1', 'ada', 'late', t(1))).toEqual({ ok: true, value: false })
        expect(await store.signInEnd('s1', t(10))).toEqual({ ok: true, value: null })
        expect(await store.signInEnd('nothing', t(1))).toEqual({ ok: true, value: null })
        await close()
      })

      test('refuses the answer to an expired sign-in', async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1', 2))
        await store.ask('s1')
        expect(await store.reply('s1', 'ada', 'late', t(2))).toEqual({ ok: true, value: false })
        await close()
      })

      test('warns each owner about each provider once', async () => {
        const { store, close } = await open()
        expect(await store.markWarned('person:ada', 'anthropic', t(1))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.markWarned('person:ada', 'anthropic', t(2))).toEqual({
          ok: true,
          value: false,
        })
        expect(await store.markWarned('organization:acme', 'anthropic', t(2))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.markWarned('person:ada', 'openai-codex', t(2))).toEqual({
          ok: true,
          value: true,
        })
        await close()
      })

      test('keeps the first installation identifier it is given', async () => {
        const { store, close } = await open()
        expect(await store.installationId('first')).toEqual({ ok: true, value: 'first' })
        expect(await store.installationId('second')).toEqual({ ok: true, value: 'first' })
        await close()
      })

      test("forgets the sign-ins a person started and the warnings of the person's access", async () => {
        const { store, close } = await open()
        const bobs = { ...signIn('s2'), personId: 'bob', ownerKey: 'person:bob' }
        await store.openSignIn(signIn('s1'))
        await store.openSignIn(bobs)
        await store.markWarned('person:ada', 'openai', t(0))
        await store.markWarned('person:bob', 'openai', t(0))
        expect(await store.forget('ada', 'person:ada')).toEqual({ ok: true, value: undefined })
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: null })
        expect(await store.signIn('s2', t(1))).toEqual({ ok: true, value: bobs })
        // Forgotten, the warning is given again; the other person's is kept.
        expect(await store.markWarned('person:ada', 'openai', t(2))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.markWarned('person:bob', 'openai', t(2))).toEqual({
          ok: true,
          value: false,
        })
        await close()
      })

      test("keeps an owner's model servers, oldest first, and removes only the owner's", async () => {
        const { store, close } = await open()
        const direct: ModelServer = {
          ...server('server-b', 'person:ada', 1),
          api: 'responses',
          machineId: null,
        }
        await store.putServer(direct)
        await store.putServer(server('server-a'))
        await store.putServer(server('server-c', 'organization:acme'))
        expect(await store.servers('person:ada')).toEqual({
          ok: true,
          value: [server('server-a'), direct],
        })
        expect(await store.server('server-b')).toEqual({ ok: true, value: direct })
        expect(await store.server('server-z')).toEqual({ ok: true, value: null })
        // Put again, a server takes its new description.
        await store.putServer({ ...direct, name: 'Renamed' })
        expect(await store.server('server-b')).toEqual({
          ok: true,
          value: { ...direct, name: 'Renamed' },
        })
        expect(await store.removeServer('person:bob', 'server-a')).toEqual({
          ok: true,
          value: false,
        })
        expect(await store.removeServer('person:ada', 'server-a')).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.removeServer('person:ada', 'server-a')).toEqual({
          ok: true,
          value: false,
        })
        expect(await store.servers('person:ada')).toEqual({
          ok: true,
          value: [{ ...direct, name: 'Renamed' }],
        })
        await close()
      })

      test("forgets the servers of the person's access and keeps the others'", async () => {
        const { store, close } = await open()
        await store.putServer(server('server-a'))
        await store.putServer(server('server-c', 'organization:acme'))
        await store.forget('ada', 'person:ada')
        expect(await store.servers('person:ada')).toEqual({ ok: true, value: [] })
        expect(await store.servers('organization:acme')).toEqual({
          ok: true,
          value: [server('server-c', 'organization:acme')],
        })
        await close()
      })

      test("keeps each owner's default model and thinking level, replaced or removed (ADR 0065)", async () => {
        const { store, close } = await open()
        expect(await store.defaultModel('person:ada')).toEqual({ ok: true, value: null })
        const qwen = { model: 'openrouter/qwen/qwen4-35b-a3b', reasoning: 'medium' } as const
        await store.setDefaultModel('person:ada', qwen)
        await store.setDefaultModel('organization:acme', { model: 'test/replies', reasoning: null })
        expect(await store.defaultModel('person:ada')).toEqual({ ok: true, value: qwen })
        await store.setDefaultModel('person:ada', { model: 'test/tools', reasoning: 'high' })
        expect(await store.defaultModel('person:ada')).toEqual({
          ok: true,
          value: { model: 'test/tools', reasoning: 'high' },
        })
        expect(await store.defaultModel('organization:acme')).toEqual({
          ok: true,
          value: { model: 'test/replies', reasoning: null },
        })
        await store.setDefaultModel('organization:acme', null)
        expect(await store.defaultModel('organization:acme')).toEqual({ ok: true, value: null })
        // Deleting the person's account forgets their default, and no one else's.
        await store.setDefaultModel('person:bob', qwen)
        await store.forget('ada', 'person:ada')
        expect(await store.defaultModel('person:ada')).toEqual({ ok: true, value: null })
        expect(await store.defaultModel('person:bob')).toEqual({ ok: true, value: qwen })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const result = await store.openSignIn(signIn('s1'))
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}

/** A sign-in of a provider, against a stand-in for that provider which takes the code `good`. */
export type SignInAgainstProvider = {
  readonly signIn: ProviderSignIn
  /** Where Wica is reached, as this provider needs it. */
  readonly redirectUrl: string
  /** What the browser comes back with, besides the code, for the page at `url`. */
  readonly back: (url: string) => Readonly<Record<string, string>>
  /** Everything the provider received outside the browser, as text. */
  readonly received: () => string
}

const contextOf = (redirectUrl: string): SignInContext => ({
  owner: { kind: 'person', personId: 'ada' },
  redirectUrl,
  state: 'the-state-of-this-sign-in',
  existing: null,
  installationId: '6f1c7e1e-6a35-4d5e-9a40-0a4f3a7f1f10',
})

/** Runs the behavior `ProviderSignIn` promises against every adapter of the port. */
export function providerSignInConformance(
  adapters: Readonly<Record<string, () => Promise<SignInAgainstProvider>>>,
): void {
  for (const [name, open] of Object.entries(adapters)) {
    const begin = async () => {
      const it = await open()
      const started = await it.signIn.start(contextOf(it.redirectUrl))
      if (!started.ok) throw new Error(started.failure.reason)
      const { url, finish } = started.value
      const comeBack = (query: Record<string, string>) =>
        finish(new URLSearchParams({ ...it.back(url), ...query }))
      return { ...it, url, comeBack }
    }
    describe(`ProviderSignIn on ${name}`, () => {
      test("sends the person to the provider's page, and names the sign-in to the provider", async () => {
        const { url, received } = await begin()
        expect(new URL(url).protocol).toBe('https:')
        expect(`${url} ${received()}`).toContain('the-state-of-this-sign-in')
      })

      test('a good code gives a credential that calls through the way it names', async () => {
        const { signIn: way, comeBack } = await begin()
        const finished = await comeBack({ code: 'good' })
        if (!finished.ok) throw new Error(finished.failure.reason)
        const material = finished.value
        if (material.kind !== 'oauth') throw new Error('a sign-in keeps what OAuth gave')
        expect(material.extra?.way).toBe(way.way)
        expect(await way.credential(material)).toBeTruthy()
        // A credential that ends is one the sign-in can make last.
        if (material.expiresAt !== null) {
          const refreshed = await way.refresh?.(material)
          expect(refreshed?.extra?.way).toBe(way.way)
        }
        await way.revoke?.(material)
      })

      test('a bad code, no code and a refusal each end in a reason, never in an exception', async () => {
        for (const query of [{ code: 'bad' }, {}, { error: 'access_denied' }]) {
          const { comeBack } = await begin()
          const finished = await comeBack(query as Record<string, string>)
          if (finished.ok) throw new Error('the sign-in kept a credential nobody gave')
          expect(finished.failure._tag).toBe('SignInRefused')
          expect(finished.failure.reason).toMatch(/\w.*[.]$/u)
        }
      })

      test('ending the credential of another way asks the provider nothing', async () => {
        const { signIn: way, received } = await open()
        await way.revoke?.({
          kind: 'oauth',
          accessToken: 'of-another-way',
          refreshToken: 'of-another-way',
          expiresAt: null,
          extra: { way: 'another' },
        })
        expect(received()).toBe('')
      })
    })
  }
}
