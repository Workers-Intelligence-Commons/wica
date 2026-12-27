// Coming in through an SSO (ADR 0081): whose account it opens, and when it closes one.

import { describe, expect, test } from 'bun:test'
import { blindWith } from '../../src/auth/blind.ts'
import { scryptPasswords } from '../../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../../src/auth/adapters/wica/sign-in.ts'
import { signInConformance } from '../../src/auth/conformance.ts'
import type { ScimSetting } from '../../src/auth/port.ts'
import type { SqliteDatabase } from '../../src/storage.ts'
import { enterBySso, fakeSso, type Known, throughSso } from './fake-sso.ts'
import { browserOf, testWica, WICA } from './harness.ts'
import { databases } from '../storage.ts'
import { hashToken } from '../../src/auth/tokens.ts'
import { sqliteAuthStores } from '../../src/auth/adapters/sqlite/store.ts'

const HOUR = 60 * 60_000

async function open(
  options: { signUp?: 'open' | 'invitation'; db?: SqliteDatabase; scim?: ScimSetting } = {},
) {
  let at = new Date('2026-12-20T10:00:00Z').getTime()
  const now = () => new Date(at)
  const sso = await fakeSso(now)
  const directory = () => options.scim ?? null
  const t = await testWica(throughSso(sso, WICA, undefined, directory), now, options)
  const browser = () => browserOf({ 'wica.test': t.fetch, 'sso.test': sso })
  /** Comes in in a new browser; who the browser then is, and where Wica left it. */
  const enter = async (who: string, tab = browser()) => {
    const last = await enterBySso(tab, WICA, who)
    return { tab, id: await t.wica.personOf(tab), to: last.headers.get('location') ?? '' }
  }
  const recheck = async () => expect(await t.signIn?.tend()).toEqual({ ok: true, value: undefined })
  const person = async (id: string | null) => {
    const found = await t.stores.people.get(id ?? '')
    if (!found.ok || found.value === null) throw new Error('nobody')
    return found.value
  }
  return { ...t, sso, browser, enter, recheck, person, later: (ms: number) => void (at += ms) }
}
type Open = Awaited<ReturnType<typeof open>>

signInConformance('through an SSO', async () => {
  const t = await open()
  return {
    wica: t.wica,
    browser: t.browser,
    driver: {
      way: 'sso',
      enter: (browser, who) => enterBySso(browser, WICA, who),
      async fail(browser) {
        t.sso.does.forges = true
        await enterBySso(browser, WICA, 'ada')
      },
    },
  }
})

describe('what an SSO answers', () => {
  const wrong: Record<string, (t: Open) => void> = {
    'another state': (t) => (t.sso.does.back = (to) => to.searchParams.set('state', 'guessed')),
    'another issuer': (t) =>
      (t.sso.does.back = (to) => to.searchParams.set('iss', 'https://evil.test')),
    'a nonce of another sign-in': (t) => (t.sso.does.claims = { nonce: 'other' }),
    'a token for another client': (t) => (t.sso.does.claims = { aud: 'other' }),
    'a token of another issuer': (t) => (t.sso.does.claims = { iss: 'https://evil.test' }),
    'a token that ended': (t) => (t.sso.does.claims = { exp: 1 }),
    'a refusal': (t) =>
      (t.sso.does.back = (to) => {
        to.searchParams.delete('code')
        to.searchParams.set('error', 'access_denied')
      }),
  }
  for (const [what, make] of Object.entries(wrong))
    test(`lets nobody in with ${what}`, async () => {
      const t = await open()
      make(t)
      const { id, to } = await t.enter('ada')
      expect(id).toBeNull()
      expect(to).toContain('/sign-in?error=')
      expect(await t.wica.countPeople()).toBe(0)
    })

  test('an answer kept from one browser signs nobody in in another', async () => {
    const t = await open()
    let answer = ''
    t.sso.does.back = (to) => void (answer = to.href)
    const started = await t.browser().fetch(new Request(`${WICA}/auth/sso/start`))
    await t.browser().fetch(new Request(started.headers.get('location') ?? ''))
    const victim = t.browser()
    await victim.fetch(new Request(answer))
    expect(await t.wica.personOf(victim)).toBeNull()
  })

  test('an SSO that is down says so on the sign-in page', async () => {
    const t = await open()
    // Someone came in just before, so Wica knows where to send the next one.
    await t.enter('ada')
    t.later(60_000)
    t.sso.does.down = true
    const answer = await t.browser().fetch(new Request(`${WICA}/auth/sso/start`))
    expect(answer.headers.get('location')).toContain('error=SsoUnreachable')
  })

  test('the name and the address come from userinfo when the ID token lacks them', async () => {
    const t = await open()
    t.sso.does.inUserinfo = true
    const { id } = await t.enter('ada')
    expect(await t.person(id)).toMatchObject({ name: 'Ada', email: 'ada@example.org' })
  })
})

describe('the address the SSO confirmed', () => {
  test('fills the one of the person once, and never changes it', async () => {
    const t = await open()
    const { id } = await t.enter('ada')
    t.sso.people.ada = { ...t.sso.people.ada, email: 'ada@married.example' } as Known
    expect((await t.enter('ada')).id).toBe(id)
    expect((await t.person(id)).email).toBe('ada@example.org')
  })

  test('is not kept when the SSO did not confirm it', async () => {
    const t = await open()
    t.sso.people.ada = { ...t.sso.people.ada, email_verified: false } as Known
    expect((await t.person((await t.enter('ada')).id)).email).toBeNull()
  })
})

const before = () => new Date('2026-12-19T10:00:00Z')

/** A server whose people came in by Wica itself, which then goes behind an SSO. */
async function moved() {
  const first = await testWica(
    (stores) =>
      wicaSignIn({
        stores,
        now: before,
        interfaceAddress: WICA,
        email: () => null,
        passwords: scryptPasswords,
        blind: blindWith('test'),
      }),
    before,
  )
  const make = (id: string, email: string | null) =>
    first.stores.people.createWithIdentity(
      { id, name: id, email, at: before() },
      { provider: 'wica', subject: id },
    )
  await make('old-ada', 'Ada@Example.org')
  await make('old-bob', 'bob@example.org')
  await make('old-cy', null)
  return open({ db: first.db, signUp: 'invitation' })
}

describe('a server that goes from Wica itself to an SSO', () => {
  test('opens each account to who confirmed its address on both sides', async () => {
    const t = await moved()
    // The accounts are there, so nobody needs an invitation.
    await t.orgs.setInstanceAdmin('old-ada', true)
    expect((await t.enter('ada')).id).toBe('old-ada')
    expect((await t.enter('bob')).id).toBe('old-bob')
    // From then on the subject opens it, whatever the address becomes.
    t.sso.people.ada = { ...t.sso.people.ada, email: 'bob@example.org' } as Known
    expect((await t.enter('ada')).id).toBe('old-ada')
  })

  test('opens nobody’s account to someone else', async () => {
    const t = await moved()
    const eve = async (who: Known) => {
      t.sso.people.eve = who
      return (await t.enter('eve')).id
    }
    // An address the SSO did not confirm.
    const first = await eve({ sub: 'eve-1', email: 'ada@example.org', email_verified: false })
    expect(first?.startsWith('old-')).toBe(false)
    expect((await t.enter('ada')).id).toBe('old-ada')
    // An address given to someone else at the SSO, after its owner came back to their account.
    const second = await eve({ sub: 'eve-2', email: 'ada@example.org', email_verified: true })
    expect(second?.startsWith('old-')).toBe(false)
    expect((await t.person(second)).email).toBeNull()
    // Bob's address changed at the SSO before he came: he is new, and his account opens to nobody.
    t.sso.people.bob = { sub: 'sub-bob', email: 'bob@new.example', email_verified: true }
    expect((await t.enter('bob')).id?.startsWith('old-')).toBe(false)
  })

  test('the same subject at another provider is someone else', async () => {
    const t = await open()
    const { id } = await t.enter('ada')
    const other = await fakeSso(before, 'https://other.test')
    other.people.ada = {
      sub: 'sub-ada',
      name: 'Eve',
      email: 'eve@example.org',
      email_verified: true,
    }
    const elsewhere = await testWica(throughSso(other, WICA, 'https://other.test'), before, {
      db: t.db,
    })
    const tab = browserOf({ 'wica.test': elsewhere.fetch, 'other.test': other })
    await enterBySso(tab, WICA, 'ada')
    const eve = await elsewhere.wica.personOf(tab)
    expect(eve).not.toBeNull()
    expect(eve).not.toBe(id)
  })
})

test('someone new needs an invitation, as an SSO may be open to the world', async () => {
  const t = await open({ signUp: 'invitation' })
  const boss = await t.enter('ada')
  await t.orgs.setInstanceAdmin(boss.id ?? '', true)
  const refused = await t.enter('bob')
  expect(refused.id).toBeNull()
  expect(refused.to).toContain('error=SignUpClosed')
  await t.stores.signUp.invite({
    email: 'bob@example.org',
    invitedBy: boss.id ?? '',
    invitedAt: new Date(),
  })
  expect((await t.enter('bob')).id).not.toBeNull()
})

test('an SSO that names an address without https gets no code and no secret', async () => {
  const t = await open()
  t.sso.does.plain = true
  const started = await t.browser().fetch(new Request(`${WICA}/auth/sso/start`))
  expect(started.headers.get('location')).toBe('/sign-in?error=SsoUnreachable')
})

describe('whether people still have access', () => {
  test('is asked again within the hour; a no cuts them, and their return gives it back', async () => {
    const t = await open()
    const [ada, bob] = [await t.enter('ada'), await t.enter('bob')]
    ;(t.sso.people.ada as Known).gone = true
    await t.recheck()
    expect(t.sso.asked).toEqual([])
    t.later(HOUR)
    await t.recheck()
    expect(await t.person(ada.id)).toMatchObject({ deactivatedBy: 'sso' })
    expect(await t.wica.personOf(ada.tab)).toBeNull()
    expect(await t.wica.personOf(bob.tab)).toBe(bob.id)
    t.later(HOUR)
    await t.recheck()
    expect(t.sso.asked.filter((who) => who === 'bob')).toHaveLength(2)
    ;(t.sso.people.ada as Known).gone = false
    expect((await t.enter('ada')).id).toBe(ada.id)
    expect(await t.person(ada.id)).toMatchObject({ deactivatedAt: null })
  })

  test('an SSO that does not answer, or refuses Wica itself, cuts nobody', async () => {
    const t = await open()
    const people = [await t.enter('ada'), await t.enter('bob')]
    for (const wrong of ['down', 'refusesClient', 'refusesRequests'] as const) {
      t.sso.does[wrong] = true
      t.later(HOUR)
      await t.recheck()
      for (const { id, tab } of people) {
        expect((await t.person(id)).deactivatedAt).toBeNull()
        expect(await t.wica.personOf(tab)).toBe(id)
      }
      t.sso.does[wrong] = false
      t.later(10 * 60_000)
      await t.recheck()
    }
    expect(t.sso.asked).toHaveLength(6)
  })

  test('a refusal that may be about Wica cuts someone only while the SSO says yes of another', async () => {
    const t = await open()
    const [ada, bob] = [await t.enter('ada'), await t.enter('bob')]
    t.sso.does.unclear = true
    ;(t.sso.people.ada as Known).gone = true
    t.later(HOUR)
    await t.recheck()
    expect(await t.person(ada.id)).toMatchObject({ deactivatedBy: 'sso' })
    expect(await t.wica.personOf(bob.tab)).toBe(bob.id)
    // Nobody is left to ask about beside the last one.
    ;(t.sso.people.bob as Known).gone = true
    t.later(HOUR)
    await t.recheck()
    expect((await t.person(bob.id)).deactivatedAt).toBeNull()
  })

  test('an SSO that gives nothing to ask with has them come in again each day', async () => {
    const t = await open()
    t.sso.does.offline = false
    const { tab, id } = await t.enter('ada')
    t.later(23 * HOUR)
    expect(await t.wica.personOf(tab)).toBe(id)
    t.later(2 * HOUR)
    expect(await t.wica.personOf(tab)).toBeNull()
    await t.recheck()
    expect((await t.person(id)).deactivatedAt).toBeNull()
    // Their Wicamarades stop too, once a month went by without them.
    t.later(30 * 24 * HOUR)
    await t.recheck()
    expect(await t.person(id)).toMatchObject({ deactivatedBy: 'sso' })
  })
})

const DAY = 24 * HOUR
/** A server where Ada confirmed her address and Cy did not, which then moves to the SSO. */
const movedToSso = async (scim?: ScimSetting) => {
  const { db } = await databases.sqlite()
  const stores = sqliteAuthStores(db)
  const at = new Date('2026-12-01T10:00:00Z')
  await stores.people.create({ id: 'ada', name: 'Ada', email: 'ada@example.org', at })
  await stores.people.create({ id: 'cy', name: 'Cy', at })
  await stores.people.create({ id: 'dee', name: 'Dee', email: 'dee@example.org', at })
  await stores.scimUsers.put({ personId: 'dee', userName: 'dee', externalId: 'x' })
  for (const personId of ['ada', 'cy', 'dee'])
    await stores.sessions.open({
      tokenHash: await hashToken(personId),
      personId,
      signedInAt: at,
      expiresAt: new Date('2027-12-01T10:00:00Z'),
    })
  const t = await open({ db, ...(scim ? { scim } : {}) })
  const reached = async (personId: string) => {
    const headers = { cookie: `wica_session=${personId}` }
    return (await t.fetch(new Request(`${WICA}/auth/session`, { headers }))).status
  }
  const waited = async () => {
    const found = await t.signIn?.awaited?.()
    return found?.ok ? found.value.people.map((it) => it.id) : null
  }
  return { ...t, reached, waited }
}

describe('after a Wica moved to an SSO', () => {
  test('people have two weeks to come in through it once, then lose their access until they do', async () => {
    const t = await movedToSso()
    await t.recheck()
    expect(await t.waited()).toEqual(['ada', 'cy', 'dee'])
    t.later(13 * DAY)
    expect((await t.enter('ada')).id).toBe('ada')
    expect(await t.waited()).toEqual(['cy', 'dee'])
    await t.recheck()
    expect([await t.reached('ada'), await t.reached('cy')]).toEqual([200, 200])
    t.later(DAY)
    await t.recheck()
    expect([await t.reached('ada'), await t.reached('cy')]).toEqual([200, 401])
    expect(await t.person('cy')).toMatchObject({ deactivatedBy: 'sso' })
    // Whoever comes later finds everything again, and whoever is new is not waited for.
    t.sso.people.dee = {
      sub: 'sub-dee',
      name: 'Dee',
      email: 'dee@example.org',
      email_verified: true,
    }
    expect((await t.enter('dee')).id).toBe('dee')
    await t.enter('bob')
    expect(await t.waited()).toEqual([])
  })

  test('nobody is cut while the SSO does not answer; those of a directory are, like the others', async () => {
    const t = await movedToSso({ tokenHash: 'x', groups: {} })
    await t.recheck()
    expect(await t.waited()).toEqual(['ada', 'cy', 'dee'])
    t.sso.does.down = true
    t.later(20 * DAY)
    await t.recheck()
    expect(await t.reached('cy')).toBe(200)
    t.sso.does.down = false
    t.later(60_000)
    await t.recheck()
    expect([await t.reached('cy'), await t.reached('dee')]).toEqual([401, 401])
  })
})
