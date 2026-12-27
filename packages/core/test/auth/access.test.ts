// What still has access to an account (ADR 0081) once its person changed how they come in, or once
// the SSO cut them: programs and keys included.

import { describe, expect, test } from 'bun:test'
import type { OtherAccessView } from '@workers-intelligence-commons/wica-client/api'
import type { ChannelTarget } from '../../src/agents/port.ts'
import type { AuthStores } from '../../src/auth/port.ts'
import type { AuthServicesOptions } from '../../src/auth/services.ts'
import { ok } from '../../src/result.ts'
import { hashToken } from '../../src/auth/tokens.ts'
import { enterBySso, fakeSso, type Known, throughSso } from './fake-sso.ts'
import { browserOf, type Site, testWica, WICA } from './harness.ts'
import { SoftDevice } from './soft-passkey.ts'
import { account, MINUTE, open, type Open, OTHER, tag } from './wica-server.ts'

const LATER = new Date('2030-01-01T00:00:00Z')

/** Gives a program a key of the person, and another one a sign-in with OAuth. */
async function programs(stores: AuthStores, personId: string) {
  const at = new Date('2026-01-01T00:00:00Z')
  const [key, access, refresh] = ['wica_key_thief', 'wica_at_program', 'wica_rt_program']
  await stores.apiKeys.create({
    id: 'k',
    personId,
    name: 'Script',
    rights: ['wica'],
    createdAt: at,
    expiresAt: null,
    tokenHash: await hashToken(key),
  })
  await stores.oauth.register({
    id: 'editor',
    name: 'Editor',
    redirectUris: ['http://127.0.0.1/back'],
    secretHash: null,
    createdAt: at,
  })
  await stores.oauth.issue({
    family: 'f',
    grant: { clientId: 'editor', personId, rights: ['wica'] },
    accessHash: await hashToken(access),
    accessExpiresAt: LATER,
    refreshHash: await hashToken(refresh),
    refreshExpiresAt: LATER,
  })
  /** What each gets from Wica: the key, the token, and the renewal of the token. */
  return async (fetch: Site) => {
    const as = async (token: string) =>
      (
        await fetch(
          new Request(`${WICA}/auth/session`, { headers: { authorization: `Bearer ${token}` } }),
        )
      ).status
    const [byKey, byToken] = [await as(key), await as(access)]
    const form = { grant_type: 'refresh_token', refresh_token: refresh, client_id: 'editor' }
    const renewed =
      byToken === 200
        ? null
        : await fetch(
            new Request(`${WICA}/oauth/token`, { method: 'POST', body: new URLSearchParams(form) }),
          )
    return [byKey, byToken, renewed === null ? null : renewed.status]
  }
}

const others = (tab: ReturnType<Open['browser']>, method = 'GET', body?: object) =>
  tab.fetch(
    new Request(`${WICA}/auth/ways/others`, {
      method,
      ...(body
        ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
        : {}),
    }),
  )

const browserNamed = (name: string): ChannelTarget => ({
  channel: 'web-push',
  endpoint: `https://push.test/${name}`,
  keys: { p256dh: 'k', auth: 'a' },
  minimum: 'low',
  name,
  off: false,
  addedAt: '2026-01-01T00:00:00Z',
})

/** Where notifications go, kept in memory. */
function destinations(first: readonly ChannelTarget[]) {
  let targets = first
  const notified: NonNullable<AuthServicesOptions['notified']> = {
    notificationSettings: async () => ok({ quietHours: null, targets }),
    setNotificationSettings: async (_person, settings) => {
      targets = targets.filter(
        (it) => it.channel === 'web-push' || (settings.targets as unknown[]).includes(it),
      )
      return ok(undefined)
    },
    removeNotificationDevice: async (_person, endpoint) => {
      targets = targets.filter((it) => it.channel !== 'web-push' || it.endpoint !== endpoint)
      return ok(undefined)
    },
  }
  return { notified, places: () => targets }
}

describe('everything else that has access', () => {
  test('is shown and ended at once after a new password, the browser and its passkey kept', async () => {
    const [mineHere, phone] = [browserNamed('mine'), browserNamed('thief')]
    const { notified, places } = destinations([
      mineHere,
      phone,
      { channel: 'email', address: 'thief@evil.test', minimum: 'low' },
    ])
    const t = await open({ emails: false, notified })
    const [here, there] = [t.browser(), t.browser()]
    const [mine, stolen] = [new SoftDevice(WICA), new SoftDevice(WICA)]
    await t.post(here, 'password/create', account('ada@example.org', 'Ada'))
    await t.passkey(here, mine, 'Mine')
    await t.passkey(here, stolen, 'Stolen')
    const reach = await programs(t.stores, (await t.who(here)) ?? '')
    await t.byPasskey(here, mine)
    await t.post(here, 'password/set', { password: OTHER })
    // A new password alone leaves them in.
    expect(await reach(t.fetch)).toEqual([200, 200, null])
    await t.byPasskey(there, stolen)
    const seen = (await (await others(here)).json()) as OtherAccessView
    expect(seen).toMatchObject({
      browsers: [{ signedInAt: expect.any(String) }],
      passkeys: [{ name: 'Stolen' }],
      programs: [
        { name: 'Editor', way: 'signed-in' },
        { name: 'Script', way: 'key' },
      ],
      notified: ['mine', 'thief', 'thief@evil.test'],
      passkeysStay: false,
    })
    expect((await others(here, 'DELETE', { endpoint: 'https://push.test/mine' })).status).toBe(204)
    expect(places()).toEqual([mineHere])
    expect(await reach(t.fetch)).toEqual([401, 401, 400])
    expect(await t.who(there)).toBeNull()
    expect(await tag(await t.byPasskey(there, stolen))).toBe('NotFound')
    expect(await t.who(here)).not.toBeNull()
    expect((await t.byPasskey(t.browser(), mine)).status).toBe(204)
    expect(await (await others(here)).json()).toMatchObject({ passkeys: [], programs: [] })
  })

  test('leaves the passkeys when nothing else would let the person in', async () => {
    const t = await open({ emails: false })
    const here = t.browser()
    const device = new SoftDevice(WICA)
    await t.post(here, 'password/create', account('ada@example.org', 'Ada'))
    await t.passkey(here, device)
    const gone = await here.fetch(new Request(`${WICA}/auth/ways/password`, { method: 'DELETE' }))
    expect(gone.status).toBe(204)
    expect(await (await others(here)).json()).toMatchObject({ passkeysStay: true })
    expect((await others(here, 'DELETE')).status).toBe(204)
    expect((await t.byPasskey(t.browser(), device)).status).toBe(204)
  })

  test('is not ended by a key before its person agrees', async () => {
    const t = await open({ emails: false })
    const here = t.browser()
    await t.post(here, 'password/create', account('ada@example.org', 'Ada'))
    const reach = await programs(t.stores, (await t.who(here)) ?? '')
    const byKey = new Request(`${WICA}/auth/ways/others`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer wica_key_thief' },
    })
    expect((await t.fetch(byKey)).status).toBe(202)
    expect(await reach(t.fetch)).toEqual([200, 200, null])
    expect(await t.who(here)).not.toBeNull()
  })

  test('two removals at the same instant leave one way in', async () => {
    const t = await open({ emails: false })
    const here = t.browser()
    const device = new SoftDevice(WICA)
    await t.post(here, 'password/create', account('ada@example.org', 'Ada'))
    await t.passkey(here, device)
    // Both read what lets the person in before either removes anything.
    const { passwords, passkeys } = t.stores
    const [read, list] = [passwords.of.bind(passwords), passkeys.list.bind(passkeys)]
    Object.assign(passwords, { of: (id: string) => read(id).finally(() => Bun.sleep(5)) })
    Object.assign(passkeys, { list: (id: string) => list(id).finally(() => Bun.sleep(5)) })
    const remove = (way: string) =>
      here.fetch(new Request(`${WICA}/auth/ways/${way}`, { method: 'DELETE' }))
    const both = await Promise.all([remove('password'), remove(`passkeys/${device.ids[0]}`)])
    expect(both.map((it) => it.status).toSorted()).toEqual([204, 409])
  })
})

test('a program connected through OAuth stops when the SSO cuts its person, and is back with them', async () => {
  let at = Date.parse('2026-12-20T10:00:00Z')
  const now = () => new Date(at)
  const sso = await fakeSso(now)
  const t = await testWica(throughSso(sso, WICA), now)
  const tab = browserOf({ 'wica.test': t.fetch, 'sso.test': sso })
  await enterBySso(tab, WICA, 'ada')
  const reach = await programs(t.stores, (await t.wica.personOf(tab)) ?? '')
  expect(await reach(t.fetch)).toEqual([200, 200, null])
  ;(sso.people.ada as Known).gone = true
  at += 60 * MINUTE
  await t.signIn?.tend()
  // Neither the token nor its renewal serves any more, and nothing was erased.
  expect(await reach(t.fetch)).toEqual([401, 401, 400])
  ;(sso.people.ada as Known).gone = false
  await enterBySso(tab, WICA, 'ada')
  expect(await reach(t.fetch)).toEqual([200, 200, null])
})

describe('a passkey that does not check who holds it', () => {
  test('is not saved, and one saved before lets in until it checks once', async () => {
    const t = await open()
    const ada = t.browser()
    await t.byLink(ada, 'ada@example.org', 'Ada')
    const device = new SoftDevice(WICA)
    const asked = (await (await t.post(ada, 'passkey/new')).json()) as {
      authenticatorSelection: { userVerification: string }
    }
    expect(asked.authenticatorSelection.userVerification).toBe('required')
    const unchecked = await t.post(ada, 'passkey/add', { response: device.create(asked, false) })
    expect(await tag(unchecked)).toBe('PasskeyRefused')

    const known = new SoftDevice(WICA)
    expect((await t.passkey(ada, known)).status).toBe(201)
    const wanted = async () =>
      ((await (await t.post(ada, 'passkey/options')).json()) as { userVerification: string })
        .userVerification
    expect(await wanted()).toBe('required')
    expect(await tag(await t.byPasskey(t.browser(), known, { checks: false }))).toBe(
      'PasskeyRefused',
    )
    // As the ones an earlier Wica kept, which never asked.
    const [id = ''] = known.ids
    const found = await t.stores.passkeys.find(id)
    if (!found.ok || found.value === null) throw new Error('no passkey')
    await t.stores.passkeys.remove(found.value.personId, id, { otherWay: true })
    await t.stores.passkeys.add({ ...found.value, verified: false })
    expect(await wanted()).toBe('preferred')
    expect((await t.byPasskey(t.browser(), known, { checks: false })).status).toBe(204)
    expect((await t.byPasskey(t.browser(), known)).status).toBe(204)
    expect((await t.byPasskey(t.browser(), known, { checks: false })).status).toBe(401)
    expect(await wanted()).toBe('required')
  })
})
