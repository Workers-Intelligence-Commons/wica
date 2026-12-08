import { describe, expect, test } from 'bun:test'
import { SESSION_TTL_MS } from '../../src/auth/authenticator.ts'
import { ALL_RIGHTS, delegate, type Principal } from '../../src/auth/port.ts'
import { SOLE_PERSON } from '../../src/auth/routes.ts'
import { signInAs, trustingMethod } from './fake-method.ts'
import { browserOf, WICA, type Site, testWica } from './harness.ts'

const get = (path: string, headers: Record<string, string> = {}) =>
  new Request(`${WICA}${path}`, { headers })
const send = (method: string, path: string, body?: unknown) =>
  new Request(`${WICA}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function principal(fetch: Site, request: Request) {
  const response = await fetch(request)
  if (response.status !== 200) return response.status
  return ((await response.json()) as { principal: Principal }).principal
}

describe('delegate', () => {
  const person: Principal = {
    kind: 'person',
    personId: 'p1',
    credential: 'session',
    rights: [ALL_RIGHTS],
  }

  test('gives an agent rights within its person’s, and a sub-agent within its parent’s', () => {
    const agent = delegate(person, 'a1', ['agents:read', 'files'])
    expect(agent).toEqual({
      ok: true,
      value: { kind: 'agent', agentId: 'a1', personId: 'p1', rights: ['agents:read', 'files'] },
    })
    if (!agent.ok) return
    expect(delegate(agent.value, 'a2', ['files'])).toEqual({
      ok: true,
      value: {
        kind: 'agent',
        agentId: 'a2',
        personId: 'p1',
        parentAgentId: 'a1',
        rights: ['files'],
      },
    })
    expect(delegate(agent.value, 'a2', ['files', ALL_RIGHTS])).toEqual({
      ok: false,
      failure: { _tag: 'RightsTooWide', rights: [ALL_RIGHTS] },
    })
  })

  test('refuses a guest', () => {
    expect(delegate({ kind: 'guest', guestId: 'g' }, 'a1', [])).toEqual({
      ok: false,
      failure: { _tag: 'GuestCannotDelegate' },
    })
  })
})

describe('sessions', () => {
  test('a sign-in opens a session until the person signs out', async () => {
    const { fetch } = await testWica([trustingMethod()])
    const browser = browserOf({ 'wica.test': fetch })
    expect(await principal(browser.fetch, get('/auth/session'))).toBe(401)
    const { personId } = (await (await browser.fetch(signInAs('ada'))).json()) as {
      personId: string
    }
    expect(await principal(browser.fetch, get('/auth/session'))).toMatchObject({
      kind: 'person',
      personId,
      credential: 'session',
      rights: [ALL_RIGHTS],
    })
    expect((await browser.fetch(send('DELETE', '/auth/session'))).status).toBe(204)
    expect(await principal(browser.fetch, get('/auth/session'))).toBe(401)
  })

  test('a session ends when it expires', async () => {
    let now = new Date('2026-12-05T10:00:00Z')
    const { fetch } = await testWica([trustingMethod()], () => now)
    const browser = browserOf({ 'wica.test': fetch })
    await browser.fetch(signInAs('ada'))
    now = new Date(now.getTime() + SESSION_TTL_MS)
    expect(await principal(browser.fetch, get('/auth/session'))).toBe(401)
  })

  test('the same subject at two methods signs in two people', async () => {
    const { fetch } = await testWica([trustingMethod('one'), trustingMethod('two')])
    const a = (await (await fetch(signInAs('ada', 'one'))).json()) as { personId: string }
    const b = (await (await fetch(signInAs('ada', 'two'))).json()) as { personId: string }
    expect(a.personId).not.toBe(b.personId)
  })

  test('a deactivated person is not signed in, by their session or anew', async () => {
    const { fetch, stores } = await testWica([trustingMethod()])
    const browser = browserOf({ 'wica.test': fetch })
    const { personId } = (await (await browser.fetch(signInAs('ada'))).json()) as {
      personId: string
    }
    await stores.people.setDeactivated(personId, new Date())
    expect(await principal(browser.fetch, get('/auth/session'))).toBe(401)
    const again = await browser.fetch(signInAs('ada'))
    expect(await again.json()).toEqual({ error: 'PersonDeactivated' })
  })
})

describe('linking', () => {
  test('needs a session, and links only the method it names', async () => {
    const { fetch, stores } = await testWica([trustingMethod('one'), trustingMethod('two')])
    const browser = browserOf({ 'wica.test': fetch })
    expect((await browser.fetch(send('POST', '/auth/link/two'))).status).toBe(401)
    const { personId } = (await (await browser.fetch(signInAs('ada', 'one'))).json()) as {
      personId: string
    }
    expect((await browser.fetch(send('POST', '/auth/link/nothing'))).status).toBe(404)
    expect((await browser.fetch(send('POST', '/auth/link/two'))).status).toBe(204)
    const linked = (await (await browser.fetch(signInAs('ada-at-two', 'two'))).json()) as {
      personId: string
    }
    expect(linked.personId).toBe(personId)
    const listed = (await (await browser.fetch(get('/auth/identities'))).json()) as {
      identities: { provider: string; subject: string }[]
    }
    expect(listed.identities.map((i) => `${i.provider}:${i.subject}`)).toEqual([
      'one:ada',
      'two:ada-at-two',
    ])
    // The link was used: the next sign-in with `two` signs in, it does not link.
    const other = (await (await browser.fetch(signInAs('eve', 'two'))).json()) as {
      personId: string
    }
    expect(other.personId).not.toBe(personId)
    expect(await stores.people.owner({ provider: 'two', subject: 'eve' })).toEqual({
      ok: true,
      value: other.personId,
    })
  })

  test('a person removes an identity, but not their last', async () => {
    const { fetch } = await testWica([trustingMethod('one'), trustingMethod('two')])
    const browser = browserOf({ 'wica.test': fetch })
    await browser.fetch(signInAs('ada', 'one'))
    await browser.fetch(send('POST', '/auth/link/two'))
    await browser.fetch(signInAs('ada', 'two'))
    expect((await browser.fetch(send('DELETE', '/auth/identities/one/ada'))).status).toBe(204)
    expect((await browser.fetch(send('DELETE', '/auth/identities/one/ada'))).status).toBe(404)
    expect((await browser.fetch(send('DELETE', '/auth/identities/two/ada'))).status).toBe(409)
  })
})

describe('API keys', () => {
  test('act for their person with their rights until revoked', async () => {
    const { fetch } = await testWica([trustingMethod()])
    const browser = browserOf({ 'wica.test': fetch })
    const { personId } = (await (await browser.fetch(signInAs('ada'))).json()) as {
      personId: string
    }
    const created = await browser.fetch(
      send('POST', '/auth/api-keys', { name: 'backup', rights: ['files'] }),
    )
    expect(created.status).toBe(201)
    const { key, token } = (await created.json()) as { key: { id: string }; token: string }
    const withKey = { authorization: `Bearer ${token}` }
    expect(await principal(fetch, get('/auth/session', withKey))).toEqual({
      kind: 'person',
      personId,
      credential: 'api-key',
      rights: ['files'],
    })
    // A key does not manage keys: that takes the person's browser.
    expect((await fetch(new Request(`${WICA}/auth/api-keys`, { headers: withKey }))).status).toBe(
      403,
    )
    expect(
      (await browser.fetch(send('PATCH', `/auth/api-keys/${key.id}`, { name: 'old' }))).status,
    ).toBe(204)
    const listed = (await (await browser.fetch(get('/auth/api-keys'))).json()) as {
      keys: { name: string }[]
    }
    expect(listed.keys.map((k) => k.name)).toEqual(['old'])
    expect((await browser.fetch(send('DELETE', `/auth/api-keys/${key.id}`))).status).toBe(204)
    expect(await principal(fetch, get('/auth/session', withKey))).toBe(401)
  })

  test('a request with a bad bearer token acts as no one, even with a session cookie', async () => {
    const { fetch } = await testWica([trustingMethod()])
    const browser = browserOf({ 'wica.test': fetch })
    await browser.fetch(signInAs('ada'))
    expect(
      await principal(
        browser.fetch,
        get('/auth/session', { authorization: 'Bearer wica_key_nope' }),
      ),
    ).toBe(401)
  })
})

describe('guests', () => {
  test('anyone takes a guest key, which then authenticates as that guest', async () => {
    const { fetch } = await testWica([])
    const created = await fetch(send('POST', '/auth/guests'))
    expect(created.status).toBe(201)
    const { id, secret } = (await created.json()) as { id: string; secret: string }
    expect(
      await principal(fetch, get('/auth/session', { 'x-wica-guest': `${id}.${secret}` })),
    ).toEqual({
      kind: 'guest',
      guestId: id,
    })
    expect(await principal(fetch, get('/auth/session', { 'x-wica-guest': `${id}.wrong` }))).toBe(
      401,
    )
  })
})

describe('single-person instance', () => {
  const mode = { kind: 'single-person', launchToken: 'launch-secret' } as const

  test('exchanges the launch token for a session of its one person', async () => {
    const { fetch } = await testWica(mode)
    const browser = browserOf({ 'wica.test': fetch })
    expect((await browser.fetch(get('/auth/launch?token=wrong'))).status).toBe(401)
    expect(await principal(browser.fetch, get('/auth/session'))).toBe(401)
    const launched = await browser.fetch(get('/auth/launch?token=launch-secret'))
    expect(launched.status).toBe(303)
    expect(await principal(browser.fetch, get('/auth/session'))).toMatchObject({
      kind: 'person',
      personId: SOLE_PERSON,
      credential: 'local',
    })
    const second = browserOf({ 'wica.test': fetch })
    await second.fetch(get('/auth/launch?token=launch-secret'))
    expect(await principal(second.fetch, get('/auth/session'))).toMatchObject({
      personId: SOLE_PERSON,
    })
  })

  test('has no sign-in method, and keeps guests', async () => {
    const { fetch } = await testWica(mode)
    expect(await (await fetch(get('/auth/methods'))).json()).toEqual({
      mode: 'single-person',
      methods: [],
    })
    expect((await fetch(send('POST', '/auth/guests'))).status).toBe(201)
  })

  test('a server with sign-in methods has no launch', async () => {
    const { fetch } = await testWica([trustingMethod()])
    expect((await fetch(get('/auth/launch?token=launch-secret'))).status).toBe(404)
  })
})
