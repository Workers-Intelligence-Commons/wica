// An administrator sets the instance over the API (ADR 0080), against an email server, an S3
// service and a server of models on this computer: each setting applies without a restart, is tried
// before it is kept, says what is wrong in a sentence, and never shows a secret again.

import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { upgradeWebSocket } from 'hono/bun'
import { blindWith } from '../../src/auth/blind.ts'
import { fakeSso, throughSso } from '../auth/fake-sso.ts'
import type { Site } from '../auth/harness.ts'
import { scryptPasswords } from '../../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../../src/auth/adapters/wica/sign-in.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { folderObjects } from '../../src/files/adapters/folder/store.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { smtpSender } from '../../src/platform/smtp.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import type { InstancePlatform } from '../../src/platform/settings.ts'
import { createInstanceSettings } from '../../src/settings/settings.ts'
import { fakeSmtp } from '../email/fake-smtp.ts'
import { s3Server } from '../files/s3-server.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { databases } from '../storage.ts'

const closing: (() => Promise<unknown> | unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

/** The files a bucket holds, without the mark by which a server tells it. */
const filesIn = (bucket: { readonly objects: ReadonlyMap<string, unknown> }) =>
  [...bucket.objects.keys()].filter((key) => !key.startsWith('check-')).toSorted()

const SETTINGS = '/api/admin/instance/settings'

/** What the servers of one Wica share: its database, its folder, and a clock a test moves. */
async function share() {
  const { db, close } = await databases.sqlite()
  const folder = await fs.mkdtemp(join(tmpdir(), 'wica-settings-'))
  closing.push(close, () => fs.rm(folder, { recursive: true, force: true }))
  return { db, folder, ahead: 0 }
}
type Shared = Awaited<ReturnType<typeof share>>

/** A Wica of several people, whose administrator is Ada, over a database another server may share. */
async function start(
  options: {
    several?: boolean
    /** Another server of the same Wica, which shares its database and its folder. */
    beside?: Shared
    masterKey?: string
    /** The name of this server, and whether it has a folder of its own, which no other one sees. */
    server?: string
    ownFolder?: boolean
    /** People come in through this SSO. */
    sso?: Site
    /** What the platform sees of who sent a request. */
    visitors?: InstancePlatform['visitors']
  } = {},
) {
  const shared = options.beside ?? (await share())
  const { db } = shared
  const folder = options.ownFolder
    ? await fs.mkdtemp(join(tmpdir(), 'wica-settings-'))
    : shared.folder
  if (options.ownFolder) closing.push(() => fs.rm(folder, { recursive: true, force: true }))
  const ports = sqlitePorts(db)
  const now = () => new Date(Date.now() + shared.ahead)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa((options.masterKey ?? 'k').repeat(32)) }),
    now,
  })
  const settings = createInstanceSettings({ store: ports.settings, secrets, now })
  const pending = new Set<Promise<unknown>>()
  const email = {
    kind: 'smtp' as const,
    sender: ({ from, smtp }: { from: string; smtp?: object }) =>
      smtpSender({ host: '', ...smtp, from }),
  }
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: { objects: folderObjects({ folder, fs }) },
    settings,
    instance: {
      several: options.several ?? true,
      email,
      trialMs: 1000,
      server: options.server ?? 'one',
      ...(options.visitors ? { visitors: options.visitors } : {}),
    },
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: {
      mode: {
        kind: 'sign-in',
        signIn: options.sso
          ? throughSso(options.sso, 'http://localhost')(ports.auth, db, now)
          : wicaSignIn({
              stores: ports.auth,
              now,
              interfaceAddress: 'http://localhost',
              passwords: scryptPasswords,
              blind: blindWith('test'),
              email: () => {
                const setting = settings.current().email
                return setting && email.sender(setting)
              },
            }),
      },
    },
    now,
    secrets,
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  closing.push(() => wica.close())
  const as = async (person: string) => {
    const headers = { ...(await arrive(ports.auth, person)), 'content-type': 'application/json' }
    return async (method: string, path: string, body?: unknown) => {
      const response = await wica.app.request(path, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return {
        status: response.status,
        text,
        // oxlint-disable-next-line typescript/no-explicit-any -- a test reads what the API says
        body: (text === '' ? null : JSON.parse(text)) as any,
      }
    }
  }
  const ada = await as('ada')
  await ports.orgs.setInstanceAdmin('ada', true)
  return {
    shared,
    wica,
    ports,
    as,
    ada,
    later: (ms: number) => void (shared.ahead += ms),
    settle: async () => {
      while (pending.size > 0) await Promise.all(pending)
    },
  }
}

/** A server of an OpenAI-compatible API with one model, behind the key `sk-good`. */
function modelServer() {
  const asked: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const { pathname } = new URL(request.url)
      asked.push(pathname)
      if (request.headers.get('authorization') !== 'Bearer sk-good')
        return Response.json({ error: { message: 'no' } }, { status: 401 })
      if (pathname === '/v1/models') return Response.json({ data: [{ id: 'small' }] })
      const { input } = (await request.json()) as { input: string[] }
      return Response.json({ data: input.map((_, index) => ({ index, embedding: [1, 0] })) })
    },
  })
  closing.push(() => server.stop(true))
  return { url: `http://127.0.0.1:${server.port}/v1`, asked }
}

test('only an administrator of the instance reads or changes a setting', async () => {
  const t = await start()
  const bob = await t.as('bob')
  const routes = t.wica.app.routes.filter(
    ({ path, method }) => path.startsWith(SETTINGS) && method !== 'ALL',
  )
  expect(routes.length).toBe(29)
  for (const { method, path } of routes) {
    const answer = await bob(method, path.replace(/:\w+/u, 'x'), method === 'GET' ? undefined : {})
    expect([method, path, answer.status]).toEqual([method, path, 403])
  }
  expect((await t.ada('GET', SETTINGS)).status).toBe(200)
})

test('email is tried, kept, used at once by the sign-in page, and its password never shown', async () => {
  const t = await start()
  const account = { user: 'wica', password: 'hunter2-email' }
  const server = await fakeSmtp({ security: 'none', account })
  closing.push(server.close)
  const links = async () =>
    ((await (await t.wica.app.request('/auth/way')).json()) as { emailLinks: boolean }).emailLinks
  expect(await links()).toBe(false)

  const setting = {
    from: 'Wica <wica@example.org>',
    host: server.host,
    port: server.port,
    security: 'none',
    user: 'wica',
  }
  const refused = await t.ada('PUT', `${SETTINGS}/email`, { ...setting, password: 'wrong' })
  expect(refused.status).toBe(422)
  expect(refused.body.reason).toContain('refuses the account, the password or the key')
  expect((await t.ada('GET', SETTINGS)).body.email).toBeNull()

  const kept = await t.ada('PUT', `${SETTINGS}/email`, { ...setting, password: account.password })
  expect(kept.status).toBe(200)
  expect(kept.body.email.smtp).toMatchObject({ user: 'wica', password: true })
  expect(kept.text).not.toContain(account.password)
  expect(await links()).toBe(true)
  expect(server.delivered).toHaveLength(0)

  expect((await t.ada('POST', `${SETTINGS}/email/trial`, { to: 'ada@example.org' })).status).toBe(
    204,
  )
  expect(server.delivered.map(({ to }) => to)).toEqual(['ada@example.org'])

  // The saved password serves the server it was saved for, and no other.
  const again = await t.ada('PUT', `${SETTINGS}/email`, { ...setting, from: 'wica@example.org' })
  expect(again.status).toBe(200)
  const thief = await t.ada('PUT', `${SETTINGS}/email`, { ...setting, host: '127.0.0.1' })
  expect([thief.status, thief.body.reason]).toEqual([
    400,
    'Give the password of the email account.',
  ])

  await server.close()
  const problem = await t.ada('POST', `${SETTINGS}/check/email`)
  expect(problem.body.problem).toContain('does not answer')
  expect((await t.ada('DELETE', `${SETTINGS}/email`)).status).toBe(200)
  expect(await links()).toBe(false)
})

test("the instance's model and search by meaning reach their server before they are kept", async () => {
  const t = await start()
  const server = modelServer()
  const model = { baseUrl: `${server.url}/`, model: 'small' }
  const reasonOf = async (body: object) =>
    (await t.ada('PUT', `${SETTINGS}/model`, body)).body.reason as string
  expect(await reasonOf(model)).toContain('asks for an API key')
  expect(await reasonOf({ ...model, key: 'sk-bad' })).toContain('refuses this API key')
  expect(await reasonOf({ ...model, model: 'big', key: 'sk-good' })).toContain(
    'has no model named big. It has small.',
  )
  expect(await reasonOf({ ...model, baseUrl: 'small.example.org' })).toContain('starts with http')
  expect(await reasonOf({ baseUrl: 'http://127.0.0.1:9/v1', model: 'small' })).toContain(
    'does not answer',
  )
  expect((await t.ada('GET', SETTINGS)).body.model).toBeNull()
  const nobodys = await t.ada('GET', '/api/models')
  expect(nobodys.text).not.toContain('wica/small')

  const kept = await t.ada('PUT', `${SETTINGS}/model`, { ...model, key: 'sk-good' })
  expect(kept.body.model).toMatchObject({ baseUrl: server.url, model: 'small', key: true })
  expect(kept.text).not.toContain('sk-good')
  expect((await t.ada('GET', '/api/models')).text).toContain('wica/small')
  const everyone = await t.ada('GET', '/api/models/everyone')
  expect(everyone.body.models[0].id).toBe('wica/small')
  // Prices change without the key being given again.
  const prices = { input: 2, output: 3, cacheRead: 0, cacheWrite: 0 }
  expect((await t.ada('PUT', `${SETTINGS}/model`, { ...model, prices })).body.model.prices).toEqual(
    prices,
  )

  const search = { baseUrl: server.url, model: 'small' }
  expect((await t.ada('PUT', `${SETTINGS}/search`, { ...search, key: 'no' })).status).toBe(422)
  const found = await t.ada('PUT', `${SETTINGS}/search`, { ...search, key: 'sk-good' })
  expect(found.body.search).toEqual({ ...search, price: null, key: true })
  expect(server.asked).toContain('/v1/embeddings')
})

test('providers, ways, clients and limits change what people are offered at once', async () => {
  const t = await start()
  const offered = async () =>
    ((await t.ada('GET', '/api/models/access/person')).body.providers as { id: string }[]).map(
      ({ id }) => id,
    )
  expect(await offered()).toContain('mistral')
  expect((await t.ada('PUT', `${SETTINGS}/providers/mistral`, { offered: false })).status).toBe(200)
  expect(await offered()).not.toContain('mistral')
  expect((await t.ada('PUT', `${SETTINGS}/providers/nobody`, { offered: false })).status).toBe(404)
  expect(await offered()).not.toContain('opencode-go')
  await t.ada('PUT', `${SETTINGS}/ways/opencode-go`, { on: true })
  expect(await offered()).toContain('opencode-go')

  const catalog = async () => (await t.ada('GET', '/api/connectors/catalog')).text
  expect(await catalog()).not.toContain('google-drive')
  const client = { clientId: 'client-1', clientSecret: 's3cret-google' }
  const saved = await t.ada('PUT', `${SETTINGS}/clients/google`, client)
  expect(saved.text).not.toContain(client.clientSecret)
  expect(await catalog()).toContain('google-drive')
  expect((await t.ada('DELETE', `${SETTINGS}/clients/google`)).status).toBe(200)
  expect(await catalog()).not.toContain('google-drive')

  const limits = await t.ada('PUT', `${SETTINGS}/limits`, { fileMaxMb: 2 })
  expect(limits.body.limits).toEqual({
    dailyWakes: 100,
    guestDailyMessages: 20,
    fileMaxMb: 2,
    personFilesMb: null,
  })
  for (const wrong of [{ fileMaxMb: 0 }, { dailyWakes: -1 }, { dailyWakes: 1.5 }])
    expect((await t.ada('PUT', `${SETTINGS}/limits`, wrong)).status).toBe(400)
})

test('files go to a bucket that was tried, and an administrator reads how far they are', async () => {
  const t = await start()
  const bucket = s3Server()
  closing.push(bucket.close)
  const thread = await t.ada('POST', '/api/conversations', { title: 'A question' })
  const add = async (text: string) => {
    const response = await t.wica.app.request(
      `/api/conversations/${thread.body.id}/files?name=${text}.txt`,
      {
        method: 'POST',
        headers: {
          ...(await arrive(t.ports.auth, 'ada')),
          'content-type': 'text/plain',
          'content-length': String(text.length),
        },
        body: text,
      },
    )
    return ((await response.json()) as { id: string }).id
  }
  const id = await add('hello')
  const { secretAccessKey, ...setting } = bucket.settings
  const put = (body: object) => t.ada('PUT', `${SETTINGS}/files/service`, body)
  const reasons = [
    await put({ ...setting, secretAccessKey: 'wrong' }),
    await put({ ...setting, bucket: 'nothing', secretAccessKey }),
    await put({ ...setting, accessKeyId: 'nobody', secretAccessKey }),
  ].map(({ status, body }) => [status, body.reason])
  expect(reasons).toEqual([
    [422, 'The bucket wica-files refuses this secret access key.'],
    [422, 'The bucket nothing does not exist at this address.'],
    [422, 'The bucket wica-files does not know this access key ID.'],
  ])
  expect((await t.ada('GET', SETTINGS)).body.files).toMatchObject({
    use: { kind: 'here' },
    next: null,
  })

  const moving = await put({ ...setting, secretAccessKey })
  expect(moving.body.files.next).toMatchObject({
    place: { kind: 's3', bucket: 'wica-files' },
    total: 1,
  })
  expect(moving.text).not.toContain(secretAccessKey)
  // Another change waits for this one.
  expect((await t.ada('PUT', `${SETTINGS}/files/here`)).status).toBe(409)
  await t.settle()
  for (let turn = 0; turn < 10; turn++) {
    t.later(60_000)
    const left = await t.wica.moveFiles()
    if (left.ok && !left.value) break
  }
  expect((await t.ada('GET', SETTINGS)).body.files).toMatchObject({
    use: { kind: 's3', bucket: 'wica-files' },
    next: null,
    leaving: null,
  })
  expect(filesIn(bucket)).toEqual([id])
  const headers = await arrive(t.ports.auth, 'ada')
  expect(await (await t.wica.app.request(`/api/files/${id}`, { headers })).text()).toBe('hello')
  const second = await add('again')
  expect(bucket.objects.has(second)).toBe(true)
})

test('a Wica of one person offers no model for everyone, no visitor and no other place', async () => {
  const t = await start({ several: false })
  for (const [method, path, body] of [
    ['PUT', 'model', { baseUrl: 'https://m.example.org/v1', model: 'm' }],
    ['PUT', 'files/service', { endpoint: 'https://s3.example.org', bucket: 'b' }],
    ['PUT', 'files/here', {}],
    ['PUT', 'limits', { guestDailyMessages: 3 }],
  ] as const) {
    const answer = await t.ada(method, `${SETTINGS}/${path}`, body)
    expect([path, answer.body.error]).toEqual([path, 'NotOffered'])
  }
  expect((await t.ada('PUT', `${SETTINGS}/limits`, { dailyWakes: 3 })).status).toBe(200)
})

/** A file of Ada, brought to `t` as her browser does. */
async function upload(t: Awaited<ReturnType<typeof start>>, text: string): Promise<string> {
  const thread = await t.ada('POST', '/api/conversations', { title: 'A question' })
  const response = await t.wica.app.request(
    `/api/conversations/${thread.body.id}/files?name=${text}.txt`,
    {
      method: 'POST',
      headers: {
        ...(await arrive(t.ports.auth, 'ada')),
        'content-type': 'text/plain',
        'content-length': String(text.length),
      },
      body: text,
    },
  )
  return ((await response.json()) as { id: string }).id
}

/** Does all that is left of a change of place, a minute at a time. */
async function moved(t: Awaited<ReturnType<typeof start>>) {
  await t.settle()
  for (let turn = 0; turn < 10; turn++) {
    t.later(60_000)
    const left = await t.wica.moveFiles()
    if (left.ok && !left.value) return
  }
}

test('the same bucket at another address only changes address, and keeps every file', async () => {
  const t = await start()
  const bucket = s3Server()
  closing.push(bucket.close)
  const ids = [await upload(t, 'one'), await upload(t, 'two')]
  expect((await t.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)).status).toBe(200)
  await moved(t)
  expect(filesIn(bucket)).toEqual(ids.toSorted())

  const endpoint = bucket.settings.endpoint.replace('127.0.0.1', 'localhost')
  const again = await t.ada('PUT', `${SETTINGS}/files/service`, { ...bucket.settings, endpoint })
  expect(again.status).toBe(200)
  expect(again.body.files).toMatchObject({ use: { kind: 's3', endpoint }, next: null })
  await moved(t)
  // Nothing of the trial stays, and nothing that was there went.
  expect(filesIn(bucket)).toEqual(ids.toSorted())
  const headers = await arrive(t.ports.auth, 'ada')
  for (const [at, text] of ['one', 'two'].entries())
    expect(await (await t.wica.app.request(`/api/files/${ids[at]}`, { headers })).text()).toBe(text)
})

test('an account made before any email was set signs in while the email server is down', async () => {
  const t = await start()
  await t.ada('PUT', '/api/admin/sign-up', { mode: 'open' })
  const proof = (path: string, email: string, password = 'boats under the old bridge') =>
    t.wica.app.request(`/auth/wica/password/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: JSON.stringify({ email, password, name: 'Grace' }),
    })
  expect((await proof('create', 'grace@example.org')).status).toBe(204)
  const server = await fakeSmtp({ security: 'none' })
  closing.push(server.close)
  const setting = {
    from: 'wica@example.org',
    host: server.host,
    port: server.port,
    security: 'none',
  }
  expect((await t.ada('PUT', `${SETTINGS}/email`, setting)).status).toBe(200)
  // An account made since then starts from a link, which proves the address.
  expect((await proof('create', 'mallory@example.org')).status).toBe(404)
  await server.close()

  expect((await proof('enter', 'grace@example.org', 'not the password')).status).toBe(401)
  expect((await proof('enter', 'grace@example.org')).status).toBe(204)
  // The password proves the account and never the address.
  const named = await t.ports.auth.people.byEmail('grace@example.org')
  expect(named.ok && named.value).toBeNull()
})

test('a lost master key leaves the settings on the screen, and each secret can be given again', async () => {
  const before = await start()
  const bucket = s3Server()
  const account = { user: 'wica', password: 'hunter2-email' }
  const server = await fakeSmtp({ security: 'none', account })
  closing.push(bucket.close, server.close)
  const id = await upload(before, 'kept')
  const email = {
    from: 'wica@example.org',
    host: server.host,
    port: server.port,
    security: 'none',
    user: 'wica',
  }
  const google = { clientId: 'client-1', clientSecret: 's3cret-google' }
  await before.ada('PUT', `${SETTINGS}/email`, { ...email, password: account.password })
  await before.ada('PUT', `${SETTINGS}/clients/google`, google)
  await before.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)
  await moved(before)

  const t = await start({ beside: before.shared, masterKey: 'z' })
  const read = await t.ada('GET', SETTINGS)
  expect(read.status).toBe(200)
  expect(read.body.email).toMatchObject({ from: 'wica@example.org', smtp: { password: false } })
  expect(read.body.files.use).toMatchObject({ kind: 's3', bucket: 'wica-files' })
  expect(read.body.clients.find((it: { vendor: string }) => it.vendor === 'google').clientId).toBe(
    'client-1',
  )
  const problemOf = async (name: string) =>
    (await t.ada('POST', `${SETTINGS}/check/${name}`)).body.problem as string
  expect(await problemOf('email')).toContain('password')
  expect(await problemOf('files')).toContain('secret access key')

  // What was saved is not taken for kept: it is asked for, then works, for the files as well.
  const { secretAccessKey, ...service } = bucket.settings
  expect((await t.ada('PUT', `${SETTINGS}/email`, email)).status).toBe(400)
  expect((await t.ada('PUT', `${SETTINGS}/files/service`, service)).status).toBe(400)
  expect(
    (await t.ada('PUT', `${SETTINGS}/email`, { ...email, password: account.password })).status,
  ).toBe(200)
  const given = await t.ada('PUT', `${SETTINGS}/files/service`, { ...service, secretAccessKey })
  expect([given.status, given.body.files?.next]).toEqual([200, null])
  expect((await t.ada('DELETE', `${SETTINGS}/clients/google`)).status).toBe(200)
  expect([await problemOf('email'), await problemOf('files')]).toEqual([null, null] as never)
  const headers = await arrive(t.ports.auth, 'ada')
  expect(await (await t.wica.app.request(`/api/files/${id}`, { headers })).text()).toBe('kept')
})

test('the password of the email account goes to no other port, security or account', async () => {
  const t = await start()
  const account = { user: 'wica', password: 'hunter2-email' }
  const [server, other] = [
    await fakeSmtp({ security: 'none', account }),
    await fakeSmtp({ security: 'none', account }),
  ]
  closing.push(server.close, other.close)
  const setting = {
    from: 'wica@example.org',
    host: server.host,
    port: server.port,
    security: 'none',
    user: 'wica',
  }
  expect(
    (await t.ada('PUT', `${SETTINGS}/email`, { ...setting, password: account.password })).status,
  ).toBe(200)
  for (const change of [{ port: other.port }, { security: 'starttls' }, { user: 'other' }]) {
    const answer = await t.ada('PUT', `${SETTINGS}/email`, { ...setting, ...change })
    expect([change, answer.body.reason]).toEqual([
      change,
      'Give the password of the email account.',
    ])
  }
  expect((await t.ada('PUT', `${SETTINGS}/email`, setting)).status).toBe(200)
})

test('an administrator reads on another server what they just saved on the first one', async () => {
  const t = await start()
  const other = await start({ beside: t.shared })
  expect((await other.ada('GET', SETTINGS)).body.limits.dailyWakes).toBe(100)
  await t.ada('PUT', `${SETTINGS}/limits`, { dailyWakes: 7 })
  expect((await other.ada('GET', SETTINGS)).body.limits.dailyWakes).toBe(7)
})

test('files another server alone has keep the change open, until an administrator goes on', async () => {
  const t = await start()
  const bucket = s3Server()
  closing.push(bucket.close)
  const [lost, kept] = [await upload(t, 'lost'), await upload(t, 'kept')]
  // As on a server that shares no folder with the one that received it.
  for (const name of await fs.readdir(t.shared.folder))
    if (name.includes(lost)) await fs.rm(join(t.shared.folder, name), { recursive: true })
  await t.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)
  await moved(t)
  const waiting = (await t.ada('GET', SETTINGS)).body.files
  expect(waiting).toMatchObject({
    use: { kind: 'here' },
    next: { copied: 1, total: 2 },
    missing: 1,
    without: false,
  })
  // The number is what the administrator agreed to, so another one is refused.
  expect((await t.ada('PUT', `${SETTINGS}/files/without`, { missing: 2 })).status).toBe(409)
  expect((await t.ada('PUT', `${SETTINGS}/files/without`, { missing: 1 })).status).toBe(200)
  await moved(t)
  const files = (await t.ada('GET', SETTINGS)).body.files
  expect(files).toMatchObject({
    use: { kind: 's3' },
    next: null,
    leaving: { place: { kind: 'here' }, alone: 1, arriving: 0 },
  })
  expect((await t.ada('DELETE', `${SETTINGS}/files/left`)).status).toBe(409)
  expect((await t.ada('DELETE', `${SETTINGS}/files/left`, { alone: 1 })).status).toBe(200)
  expect((await t.ada('GET', SETTINGS)).body.files.leaving).toBeNull()
  const headers = await arrive(t.ports.auth, 'ada')
  expect(await (await t.wica.app.request(`/api/files/${kept}`, { headers })).text()).toBe('kept')
  expect((await t.wica.app.request(`/api/files/${lost}`, { headers })).status).toBe(404)
})

test('a place Wica already uses is recognized when the files come back to it, or when it is silent', async () => {
  const t = await start()
  const bucket = s3Server()
  closing.push(bucket.close)
  await t.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)
  // The change under way goes to this bucket: its other address takes the place of the first.
  const endpoint = bucket.settings.endpoint.replace('127.0.0.1', 'localhost')
  const again = await t.ada('PUT', `${SETTINGS}/files/service`, { ...bucket.settings, endpoint })
  expect(again.body.files.next.place).toMatchObject({ endpoint })
  await moved(t)
  await bucket.close()
  // Nothing can tell whether another bucket is this one, so nothing is copied or emptied.
  const other = s3Server()
  closing.push(other.close)
  const answer = await t.ada('PUT', `${SETTINGS}/files/service`, other.settings)
  expect([answer.status, answer.body.reason]).toEqual([
    expect.any(Number),
    expect.stringContaining('cannot tell whether this is the same place'),
  ])
  expect(answer.status).toBeGreaterThanOrEqual(400)
  expect(other.objects.size).toBe(0)
})

/** What the screen says of the files when it opens on this server. */
const problemAt = async (t: Awaited<ReturnType<typeof start>>) =>
  (await t.ada('POST', `${SETTINGS}/check/files`)).body as {
    problem: string | null
    server: string | null
  }

/** Does what the timer of a server does, for a while. */
async function runs(...servers: Awaited<ReturnType<typeof start>>[]) {
  for (let turn = 0; turn < 8; turn++) {
    for (const t of servers) await t.wica.moveFiles()
    servers[0]!.later(10_000)
  }
}

test('a server that was off while the files came back to a folder it lacks is told of', async () => {
  const t = await start({ server: 'one' })
  const bucket = s3Server()
  closing.push(bucket.close)
  const id = await upload(t, 'letter')
  await t.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)
  await moved(t)
  // The other server is off meanwhile.
  await t.ada('PUT', `${SETTINGS}/files/here`)
  await moved(t)
  expect(await problemAt(t)).toEqual({ problem: null, server: null })

  const other = await start({ beside: t.shared, server: 'two', ownFolder: true })
  const headers = await arrive(t.ports.auth, 'ada')
  expect((await other.wica.app.request(`/api/files/${id}`, { headers })).status).toBe(404)
  await runs(other, t)
  // Whichever server answers the screen, it names the one that lacks the files.
  for (const on of [t, other]) {
    const { problem, server } = await problemAt(on)
    expect(server).toBe('two')
    expect(problem).toContain('two does not see the files')
  }
})

test('a server added without the folder is told of, though no file ever moved', async () => {
  const t = await start({ server: 'one' })
  await upload(t, 'letter')
  await runs(t)
  const other = await start({ beside: t.shared, server: 'two', ownFolder: true })
  // Even before its timer ran, when the screen opens on it.
  expect((await problemAt(other)).server).toBe('two')
  expect((await problemAt(t)).server).toBe('two')
})

test('a service that stopped for good is left with the number of files lost, and found again', async () => {
  const t = await start()
  const bucket = s3Server()
  closing.push(bucket.close)
  const id = await upload(t, 'letter')
  await t.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)
  await moved(t)
  const leave = (lost: number) => t.ada('PUT', `${SETTINGS}/files/given-up`, { lost })
  const open = async (file: string) =>
    t.wica.app.request(`/api/files/${file}`, { headers: await arrive(t.ports.auth, 'ada') })

  // It works, so its files can be copied: it is not left.
  expect((await leave(1)).body.reason).toContain('This service works')
  bucket.stop(true)
  expect((await t.ada('PUT', `${SETTINGS}/files/here`)).body.reason).toContain('leave it')
  expect((await t.ada('GET', SETTINGS)).body.files.only).toBe(1)
  const refused = await leave(0)
  expect([refused.status, refused.body.reason]).toEqual([409, expect.stringContaining('1')])
  expect((await t.ada('GET', SETTINGS)).body.files.use.kind).toBe('s3')

  const left = await leave(1)
  expect(left.status).toBe(200)
  expect(left.body.files).toMatchObject({
    use: { kind: 'here' },
    leaving: null,
    only: 0,
    left: [{ place: { bucket: 'wica-files', key: false }, files: 1 }],
  })
  expect((await open(id)).status).toBe(404)
  const later = await upload(t, 'later')
  expect(await (await open(later)).text()).toBe('later')
  // Nothing was erased there, not even the mark that tells the bucket.
  expect(bucket.objects.has(id)).toBe(true)

  bucket.stop(false)
  // The service is back at another address, with another key for all Wica knows.
  const endpoint = bucket.settings.endpoint.replace('127.0.0.1', 'localhost')
  const back = await t.ada('PUT', `${SETTINGS}/files/service`, { ...bucket.settings, endpoint })
  expect([back.status, back.body.files.left]).toEqual([200, []])
  expect(await (await open(id)).text()).toBe('letter')
  await moved(t)
  for (const [file, text] of [
    [id, 'letter'],
    [later, 'later'],
  ] as const)
    expect(await (await open(file)).text()).toBe(text)
  expect((await t.ada('GET', SETTINGS)).body.files).toMatchObject({ use: { endpoint }, next: null })
})

test('a bucket is known at a new address even when the former one no longer answers', async () => {
  const t = await start()
  const bucket = s3Server()
  closing.push(bucket.close)
  const id = await upload(t, 'letter')
  // The address in use goes through another server, which stops.
  const front = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request) => bucket.answer(request),
  })
  closing.push(() => front.stop(true))
  const endpoint = `http://127.0.0.1:${front.port}`
  await t.ada('PUT', `${SETTINGS}/files/service`, { ...bucket.settings, endpoint })
  await moved(t)
  await front.stop(true)
  const again = await t.ada('PUT', `${SETTINGS}/files/service`, bucket.settings)
  expect(again.body.files).toMatchObject({
    use: { endpoint: bucket.settings.endpoint },
    next: null,
  })
  const headers = await arrive(t.ports.auth, 'ada')
  expect(await (await t.wica.app.request(`/api/files/${id}`, { headers })).text()).toBe('letter')
})

test('an administrator sets the claim by which the SSO names the people of the directory', async () => {
  const { ada } = await start({ sso: await fakeSso(() => new Date()) })
  const set = (claim: string) => ada('PUT', '/api/admin/instance/settings/scim/claim', { claim })
  expect((await set('oid')).status).toBe(404)
  expect((await ada('POST', '/api/admin/instance/settings/scim/token', {})).status).toBe(201)
  const read = async () => (await ada('GET', '/api/admin/instance/settings')).body.scim
  expect(await read()).toEqual({ claim: 'sub', groups: [] })
  expect((await set('oid')).body.scim.claim).toBe('oid')
  // One that people edit or share would let someone in as someone else.
  for (const claim of ['email', 'preferred_username', 'name', 'tid', '', 'two words'])
    expect((await set(claim)).status).toBe(400)
  // A new token and other groups keep it.
  await ada('POST', '/api/admin/instance/settings/scim/token', {})
  await ada('PUT', '/api/admin/instance/settings/scim/groups', { groups: [] })
  expect((await read()).claim).toBe('oid')
})

test('the proxy in front of Wica is set once it says who the administrator is, and removed', async () => {
  // It writes the address of the visitor in one header.
  const t = await start({
    visitors: async (_request, proxy) => ({
      address: proxy?.header === 'x-real-ip' && proxy.count === 1 ? '198.51.100.4' : null,
      through: '172.20.0.1',
    }),
  })
  const seen = async () => (await t.ada('GET', SETTINGS)).body.visitors
  expect(await seen()).toEqual({ proxy: null, address: null, through: '172.20.0.1' })
  const real = { header: 'X-Real-IP', from: '203.0.113.0/24, 2001:db8::/32' }
  expect((await t.ada('POST', `${SETTINGS}/proxy/trial`, real)).body).toEqual({
    address: '198.51.100.4',
  })
  // What tells nothing of the person who asks is refused, and changes nothing.
  for (const wrong of [{ header: 'X-Forwarded-For' }, { ...real, count: 2 }])
    for (const [method, path] of [
      ['PUT', 'proxy'],
      ['POST', 'proxy/trial'],
    ] as const) {
      const refused = await t.ada(method, `${SETTINGS}/${path}`, wrong)
      expect(refused.body.error).toBe('NotWorking')
    }
  for (const wrong of [
    { header: 'two words' },
    { header: 'x-wica-client-address' },
    { ...real, count: 0 },
    { ...real, from: 'proxy.example.org' },
    { ...real, from: '1.2.3' },
    { ...real, from: '203.0.113.0/33' },
    // Every address: anyone could then write who they are.
    { ...real, from: '0.0.0.0/0' },
    { ...real, from: '203.0.113.0/24, ::/0' },
    { ...real, from: '203.0.113.4/00' },
  ])
    expect((await t.ada('PUT', `${SETTINGS}/proxy`, wrong)).body.error).toBe('InvalidRequest')
  expect((await seen()).proxy).toBeNull()
  const kept = { header: 'x-real-ip', count: 1, from: ['203.0.113.0/24', '2001:db8::/32'] }
  expect((await t.ada('PUT', `${SETTINGS}/proxy`, real)).body.visitors.proxy).toEqual(kept)
  expect((await t.ada('DELETE', `${SETTINGS}/proxy`)).body.visitors.proxy).toBeNull()
})

test('where the platform says who each visitor is, no proxy can be set', async () => {
  const t = await start()
  expect((await t.ada('GET', SETTINGS)).body.visitors).toBeNull()
  const set = await t.ada('PUT', `${SETTINGS}/proxy`, { header: 'x-real-ip' })
  expect(set.body.error).toBe('NotOffered')
})
