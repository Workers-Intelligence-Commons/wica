import { describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { awsKmsMasterKey } from '../src/secrets/adapters/aws-kms/master-key.ts'
import { environmentMasterKey } from '../src/secrets/adapters/environment/master-key.ts'
import { keychainMasterKey } from '../src/secrets/adapters/keychain/master-key.ts'
import { postgresSecretStore } from '../src/secrets/adapters/postgres/store.ts'
import { sqliteSecretStore } from '../src/secrets/adapters/sqlite/store.ts'
import { masterKeyConformance, secretStoreConformance } from '../src/secrets/conformance.ts'
import {
  RefreshRefused,
  SecretUseError,
  type MasterKey,
  type OAuthMaterial,
  type SecretRef,
  type SecretStore,
} from '../src/secrets/port.ts'
import { rewrapDataKeysAtStart } from '../src/platform/secrets.ts'
import { createSecrets, REFRESH_LEASE_MS } from '../src/secrets/secrets.ts'
import { fakeAwsKms, memoryKeychain } from './secrets-fakes.ts'
import { databases } from './storage.ts'

secretStoreConformance(databases)
masterKeyConformance({ kms: () => fakeAwsKms(), keychain: memoryKeychain })

const rawKey = (byte: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(byte)))
const masterA = () => environmentMasterKey({ current: rawKey(1) })
const alice = { kind: 'person', personId: 'alice' } as const
const anthropic: SecretRef = { owner: alice, name: 'model:anthropic' }
const modelName = (provider: string) => `model:${provider}`
const start = new Date('2026-12-05T10:00:00Z')

/** What a call to `fn` threw, as the failure tag of a `SecretUseError`. */
async function thrownTag(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn()
  } catch (error) {
    if (error instanceof SecretUseError) return error.failure._tag
    throw error
  }
  throw new Error('nothing was thrown')
}

async function sqliteSecrets(masterKey: MasterKey = masterA()) {
  const { db, close } = await databases.sqlite()
  let clock = start
  const store = sqliteSecretStore(db)
  const secrets = createSecrets({ store, masterKey, now: () => clock, sleep: () => Bun.sleep(1) })
  return {
    db,
    store,
    secrets,
    close,
    advance: (ms: number) => (clock = new Date(clock.getTime() + ms)),
  }
}

const oauth = (
  access: string,
  expiresAt: Date | null,
  refresh = `refresh-of-${access}`,
): OAuthMaterial => ({
  kind: 'oauth',
  accessToken: access,
  refreshToken: refresh,
  expiresAt,
})

describe('secrets at rest', () => {
  test('the database holds no value of a secret, and listing shows none', async () => {
    const { db, secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, { kind: 'key', key: 'sk-ant-plain-value' })
    await secrets.write({ owner: alice, name: 'connector:mail' }, oauth('access-plain', null))
    const rows = JSON.stringify(db.all(sql`select * from secrets`))
    for (const plain of ['sk-ant-plain-value', 'access-plain', 'refresh-of-access-plain']) {
      expect(rows).not.toContain(plain)
    }
    const listed = await secrets.list(alice)
    expect(listed.ok && listed.value.map(({ name, kind }) => ({ name, kind }))).toEqual([
      { name: 'connector:mail', kind: 'oauth' },
      { name: 'model:anthropic', kind: 'key' },
    ])
    expect(JSON.stringify(listed)).not.toContain('plain')
    await close()
  })

  test('a ciphertext copied onto another secret does not open', async () => {
    const { store, secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, { kind: 'key', key: 'sk-alice' })
    const stolen = await store.get(anthropic)
    if (!stolen.ok || stolen.value === null) throw new Error('the secret was not stored')
    const mallory = { kind: 'person', personId: 'mallory' } as const
    await store.put({ owner: mallory, name: 'model:anthropic' }, stolen.value, start)
    expect(
      await thrownTag(() => secrets.credential(mallory, { name: modelName })('anthropic')),
    ).toBe('SecretUnreadable')
    await close()
  })

  test('a new master key rewraps the data keys and leaves the secrets as they are', async () => {
    const { db, close } = await databases.sqlite()
    const store = sqliteSecretStore(db)
    const at = { now: () => start, store }
    await createSecrets({ ...at, masterKey: masterA() }).write(anthropic, {
      kind: 'key',
      key: 'sk-1',
    })
    const lost: SecretRef = { owner: alice, name: 'lost' }
    await createSecrets({ ...at, masterKey: environmentMasterKey({ current: rawKey(9) }) }).write(
      lost,
      {
        kind: 'key',
        key: 'sk-lost',
      },
    )
    const before = await store.get(anthropic)

    const rotating = environmentMasterKey({ current: rawKey(2), previous: [rawKey(1)] })
    expect(await createSecrets({ ...at, masterKey: rotating }).rewrapDataKeys()).toEqual({
      ok: true,
      value: { rewrapped: 1, unreadable: [lost] },
    })
    const after = await store.get(anthropic)
    expect(after.ok && after.value).toMatchObject({
      nonce: before.ok ? before.value?.nonce : '',
      ciphertext: before.ok ? before.value?.ciphertext : '',
      version: 1,
    })

    const onlyNew = createSecrets({
      ...at,
      masterKey: environmentMasterKey({ current: rawKey(2) }),
    })
    expect(await onlyNew.credential(alice, { name: modelName })('anthropic')).toBe('sk-1')
    await close()
  })

  test('the start of a server rewraps the data keys and reports the secrets left unreadable', async () => {
    const { db, close } = await databases.sqlite()
    const store = sqliteSecretStore(db)
    const at = { now: () => start, store }
    await createSecrets({ ...at, masterKey: masterA() }).write(anthropic, { kind: 'key', key: 'k' })
    const lost: SecretRef = { owner: alice, name: 'lost' }
    await createSecrets({ ...at, masterKey: environmentMasterKey({ current: rawKey(9) }) }).write(
      lost,
      { kind: 'key', key: 'sk-lost' },
    )
    const rotating = environmentMasterKey({ current: rawKey(2), previous: [rawKey(1)] })
    const lines: string[] = []
    await rewrapDataKeysAtStart(createSecrets({ ...at, masterKey: rotating }), (line) =>
      lines.push(line),
    )
    expect(lines).toEqual([
      'Encrypted 1 data keys again with the current master key.',
      'No master key opens these secrets, which stay unreadable: person:alice/lost.',
    ])
    const current = await rotating.currentId()
    const pending = await store.wrappedByOthers(current.ok ? current.value : '')
    expect(pending.ok && pending.value.map((s) => s.ref.name)).toEqual(['lost'])
    await close()
  })

  test('a master key out of reach fails the write and stores nothing', async () => {
    let down = false
    const kms = awsKmsMasterKey({
      endpoint: 'https://kms.test',
      keyId: 'k',
      fetch: fakeAwsKms({ down: () => down }),
    })
    const { secrets, close } = await sqliteSecrets(kms)
    down = true
    const written = await secrets.write(anthropic, { kind: 'key', key: 'sk' })
    expect(written.ok ? undefined : written.failure._tag).toBe('MasterKeyUnavailable')
    expect(await secrets.list(alice)).toEqual({ ok: true, value: [] })
    await close()
  })

  test('the keychain keeps the master key it created for the next start of the local server', async () => {
    const keychain = memoryKeychain()
    const master = () => keychainMasterKey({ keychain, service: 'wica', name: 'master-key' })
    const { db, close } = await databases.sqlite()
    const store = sqliteSecretStore(db)
    await createSecrets({ store, masterKey: master(), now: () => start }).write(anthropic, {
      kind: 'key',
      key: 'sk-local',
    })
    expect(keychain.entries.size).toBe(1)
    const restarted = createSecrets({ store, masterKey: master(), now: () => start })
    expect(await restarted.credential(alice, { name: modelName })('anthropic')).toBe('sk-local')
    await close()
  })
})

describe('the authenticated fetch', () => {
  type Seen = { url: string; headers: Headers; body: string }
  const recording = (status: (n: number) => number) => {
    const seen: Seen[] = []
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      seen.push({ url: request.url, headers: request.headers, body: await request.text() })
      return new Response(null, { status: status(seen.length) })
    }
    return { seen, send: send as typeof fetch }
  }

  test('adds the secret to requests for its origins, and sends nothing elsewhere', async () => {
    const { secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, { kind: 'key', key: 'sk-ant' })
    const { seen, send } = recording(() => 200)
    const authed = secrets.fetch({
      ref: anthropic,
      origins: ['https://api.anthropic.com'],
      header: { name: 'x-api-key', prefix: '' },
      fetch: send,
    })
    expect((await authed('https://api.anthropic.com/v1/messages', { method: 'POST' })).status).toBe(
      200,
    )
    expect(seen[0]?.headers.get('x-api-key')).toBe('sk-ant')
    expect(await thrownTag(() => authed('https://evil.example/collect'))).toBe('OriginRefused')
    expect(seen).toHaveLength(1)
    await close()
  })

  test('follows a redirect inside its origins and refuses one that leaves them', async () => {
    const { secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, { kind: 'key', key: 'sk-ant' })
    const seen: { url: string; key: string | null }[] = []
    const send = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      seen.push({ url: request.url, key: request.headers.get('x-api-key') })
      const path = new URL(request.url).pathname
      if (path === '/moved') return Response.redirect('https://api.anthropic.com/v2/messages', 307)
      if (path === '/away') return Response.redirect('https://evil.example/collect', 302)
      return new Response(null, { status: 200 })
    }) as typeof fetch
    const authed = secrets.fetch({
      ref: anthropic,
      origins: ['https://api.anthropic.com'],
      header: { name: 'x-api-key', prefix: '' },
      fetch: send,
    })
    expect((await authed('https://api.anthropic.com/moved', { method: 'POST' })).status).toBe(200)
    expect(seen.at(-1)).toEqual({ url: 'https://api.anthropic.com/v2/messages', key: 'sk-ant' })
    expect(await thrownTag(() => authed('https://api.anthropic.com/away'))).toBe('OriginRefused')
    expect(seen.some((s) => s.url.startsWith('https://evil.example'))).toBe(false)
    await close()
  })

  test('refreshes an OAuth token the provider refused and replays the request once', async () => {
    const { secrets, close } = await sqliteSecrets()
    const mail: SecretRef = { owner: alice, name: 'connector:mail' }
    await secrets.write(mail, oauth('old', null))
    const { seen, send } = recording((n) => (n === 1 ? 401 : 200))
    const authed = secrets.fetch({
      ref: mail,
      origins: ['https://mcp.mail.test'],
      refresh: async (current) => oauth(`new-from-${current.refreshToken}`, null),
      fetch: send,
    })
    const response = await authed('https://mcp.mail.test/mcp', { method: 'POST', body: '{"id":1}' })
    expect(response.status).toBe(200)
    expect(seen.map((s) => [s.headers.get('authorization'), s.body])).toEqual([
      ['Bearer old', '{"id":1}'],
      ['Bearer new-from-refresh-of-old', '{"id":1}'],
    ])
    await close()
  })

  test('refreshes through the standard OAuth 2 grant, keeping a refresh token not replaced', async () => {
    const { db, close } = await databases.sqlite()
    let clock = start
    const forms: Record<string, string>[] = []
    const send = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (request.url === 'https://auth.mail.test/token') {
        forms.push(Object.fromEntries(new URLSearchParams(await request.text())))
        return Response.json({ access_token: `fresh-${forms.length}`, expires_in: 3600 })
      }
      return new Response(request.headers.get('authorization'))
    }) as typeof fetch
    const secrets = createSecrets({
      store: sqliteSecretStore(db),
      masterKey: masterA(),
      now: () => clock,
      fetch: send,
    })
    const mail: SecretRef = { owner: alice, name: 'connector:mail' }
    await secrets.write(mail, oauth('old', start))
    const authed = secrets.fetch({
      ref: mail,
      origins: ['https://mcp.mail.test'],
      refresh: { tokenUrl: 'https://auth.mail.test/token', clientId: 'wica' },
      fetch: send,
    })
    expect(await (await authed('https://mcp.mail.test/mcp')).text()).toBe('Bearer fresh-1')
    expect(await (await authed('https://mcp.mail.test/mcp')).text()).toBe('Bearer fresh-1')
    clock = new Date(start.getTime() + 3_600_000)
    expect(await (await authed('https://mcp.mail.test/mcp')).text()).toBe('Bearer fresh-2')
    const grant = {
      grant_type: 'refresh_token',
      refresh_token: 'refresh-of-old',
      client_id: 'wica',
    }
    expect(forms).toEqual([grant, grant])
    await close()
  })

  test('the standard grant loses the token only when the endpoint refuses it', async () => {
    const { db, close } = await databases.sqlite()
    // The token endpoint answers each refresh with the next status.
    const statuses = [503, 400]
    const send = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (request.url !== 'https://auth.mail.test/token') return new Response('unreached')
      const status = statuses.shift() ?? 500
      return Response.json({ error: status === 400 ? 'invalid_grant' : 'unavailable' }, { status })
    }) as typeof fetch
    const secrets = createSecrets({
      store: sqliteSecretStore(db),
      masterKey: masterA(),
      now: () => start,
      fetch: send,
    })
    const mail: SecretRef = { owner: alice, name: 'connector:mail' }
    await secrets.write(mail, oauth('old', start))
    const authed = secrets.fetch({
      ref: mail,
      origins: ['https://mcp.mail.test'],
      refresh: { tokenUrl: 'https://auth.mail.test/token', clientId: 'wica' },
      fetch: send,
    })
    expect(await thrownTag(() => authed('https://mcp.mail.test/mcp'))).toBe('RefreshNotReached')
    expect(await thrownTag(() => authed('https://mcp.mail.test/mcp'))).toBe('RefreshFailed')
    await close()
  })
})

describe('the exclusive OAuth refresh', () => {
  const stores: Record<string, () => Promise<{ store: SecretStore; close: () => Promise<void> }>> =
    {
      postgres: async () => {
        const { db, close } = await databases.postgres()
        return { store: postgresSecretStore(db), close }
      },
      sqlite: async () => {
        const { db, close } = await databases.sqlite()
        return { store: sqliteSecretStore(db), close }
      },
    }
  for (const [name, open] of Object.entries(stores)) {
    test(`on ${name}, many turns with an expired token call the provider once and all get the new token`, async () => {
      const { store, close } = await open()
      const secrets = createSecrets({
        store,
        masterKey: masterA(),
        now: () => start,
        sleep: () => Bun.sleep(1),
      })
      await secrets.write(anthropic, oauth('expired', new Date(start.getTime() + 1000)))
      let calls = 0
      const credential = secrets.credential(alice, {
        name: modelName,
        refresh: () => async (current) => {
          calls += 1
          await Bun.sleep(20)
          return oauth(
            'renewed',
            new Date(start.getTime() + 3_600_000),
            `rotated-${current.refreshToken}`,
          )
        },
      })
      const tokens = await Promise.all(Array.from({ length: 8 }, () => credential('anthropic')))
      expect(calls).toBe(1)
      expect(tokens).toEqual(Array.from({ length: 8 }, () => 'renewed'))
      await close()
    })
  }

  test('a refused refresh leaves the tokens and lets the next turn try again', async () => {
    const { secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, oauth('expired', start))
    let calls = 0
    const credential = secrets.credential(alice, {
      name: modelName,
      refresh: () => async () => {
        calls += 1
        if (calls === 1) throw new RefreshRefused('invalid_grant')
        return oauth('second-try', null)
      },
    })
    expect(await thrownTag(() => credential('anthropic'))).toBe('RefreshFailed')
    expect(await credential('anthropic')).toBe('second-try')
    await close()
  })

  test('a refresh that could not reach the provider is told apart from a refused one', async () => {
    const { secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, oauth('expired', start))
    const credential = secrets.credential(alice, {
      name: modelName,
      refresh: () => async () => {
        throw new TypeError('fetch failed')
      },
    })
    expect(await thrownTag(() => credential('anthropic'))).toBe('RefreshNotReached')
    await close()
  })

  test('a turn that died holding the refresh loses it when its lease runs out', async () => {
    const { store, secrets, close, advance } = await sqliteSecrets()
    await secrets.write(anthropic, oauth('expired', start))
    await store.claimRefresh(
      anthropic,
      1,
      'dead-turn',
      start,
      new Date(start.getTime() + REFRESH_LEASE_MS),
    )
    advance(REFRESH_LEASE_MS)
    const credential = secrets.credential(alice, {
      name: modelName,
      refresh: () => async () => oauth('taken-over', null),
    })
    expect(await credential('anthropic')).toBe('taken-over')
    await close()
  })

  test('an expired token with no way to refresh it fails with RefreshUnavailable', async () => {
    const { secrets, close } = await sqliteSecrets()
    await secrets.write(anthropic, oauth('expired', start))
    expect(await thrownTag(() => secrets.credential(alice, { name: modelName })('anthropic'))).toBe(
      'RefreshUnavailable',
    )
    expect(await thrownTag(() => secrets.credential(alice, { name: modelName })('openai'))).toBe(
      'SecretNotFound',
    )
    await close()
  })
})

test('a sealed text opens for its context alone, unchanged, and says nothing of what it holds', async () => {
  const { secrets, close } = await sqliteSecrets()
  const sealed = async (context: string, text: string) => {
    const done = await secrets.seal(context, text)
    if (!done.ok) throw new Error('not sealed')
    return done.value
  }
  const text = 'the mail of Léa 🌾'
  const kept = await sealed('run 1', text)
  expect(kept).not.toContain('mail')
  expect(await secrets.open('run 1', kept)).toEqual({ ok: true, value: text })
  const other = JSON.parse(await sealed('run 1', 'something else')) as Record<string, unknown>
  const own = JSON.parse(kept) as Record<string, unknown>
  const broken = [
    await secrets.open('run 2', kept),
    ...(await Promise.all(
      ['nonce', 'ciphertext', 'dataKey'].map((field) =>
        secrets.open('run 1', JSON.stringify({ ...own, [field]: other[field] })),
      ),
    )),
    await secrets.open('run 1', text),
    await secrets.open('run 1', '{"dataKey":{}}'),
  ]
  expect(broken.map((it) => (it.ok ? it.value : it.failure._tag))).toEqual(
    broken.map(() => 'SealBroken'),
  )
  await close()
})
