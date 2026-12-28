// Coming in through an SSO (ADR 0081): whose account it opens, and when it closes one.

import { describe, expect, test } from 'bun:test'
import { blindWith } from '../../src/auth/blind.ts'
import { scryptPasswords } from '../../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../../src/auth/adapters/wica/sign-in.ts'
import { type Browser, signInConformance } from '../../src/auth/conformance.ts'
import type { ScimSetting } from '../../src/auth/port.ts'
import type { SqliteDatabase } from '../../src/storage.ts'
import { enterBySso, fakeSso, type Known, throughSso } from './fake-sso.ts'
import { browserOf, testWica, WICA } from './harness.ts'
import { databases } from '../storage.ts'
import { hashToken } from '../../src/auth/tokens.ts'
import { sqliteAuthStores } from '../../src/auth/adapters/sqlite/store.ts'

const HOUR = 60 * 60_000
/** Where someone goes who said that they are new. */
const NEW = `${WICA}/auth/sso/start?new=1`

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
  const enter = async (who: string, tab = browser(), start?: string) => {
    const last = await enterBySso(tab, WICA, who, start)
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
      return (await t.enter('eve', undefined, NEW)).id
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
    expect((await t.enter('bob', undefined, NEW)).id?.startsWith('old-')).toBe(false)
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
const post = (tab: Browser, path: string, token: string) =>
  tab.fetch(
    new Request(`${WICA}/auth/sso/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }),
  )

/** A server where Ada and Dee confirmed their address and Cy did not, which then moves to the SSO. */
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
  await t.orgs.setInstanceAdmin('ada', true)
  t.sso.people.dee = known('dee')
  const reached = async (personId: string) => {
    const headers = { cookie: `wica_session=${personId}` }
    return (await t.fetch(new Request(`${WICA}/auth/session`, { headers }))).status
  }
  const awaited = async () => {
    const found = await t.signIn?.awaited?.()
    if (!found?.ok) throw new Error('unread')
    return found.value
  }
  const waited = async () => (await awaited()).people.map((it) => it.id)
  /** The token of a link that ties the account of `personId`. */
  const link = async (personId: string) => {
    const made = await t.signIn?.linkFor?.(personId)
    if (!made?.ok || made.value === null) throw new Error('no link')
    return new URL(made.value.url).hash.slice(1)
  }
  /** Opens the link, then signs in at the SSO as `who`; who the browser then is. */
  const follow = async (token: string, who: string, tab = t.browser()) => {
    const answer = await post(tab, 'link', token)
    if (!answer.ok) return { status: answer.status, id: null, to: '' }
    const { to } = (await answer.json()) as { to: string }
    return { status: 200, ...(await t.enter(who, tab, to)) }
  }
  return { ...t, reached, awaited, waited, link, follow }
}
const known = (who: string): Known => ({ ...unconfirmed(who), email_verified: true })
/** Someone the SSO says an address of, without saying that it confirmed it. */
const unconfirmed = (who: string): Known => ({
  sub: `sub-${who}`,
  name: who,
  email: `${who}@example.org`,
})

describe('after a Wica moved to an SSO', () => {
  test('people have two weeks from the day an administrator came in, then lose their access until they come', async () => {
    const t = await movedToSso()
    await t.recheck()
    expect(await t.waited()).toEqual(['ada', 'cy', 'dee'])
    expect((await t.awaited()).until).toBeNull()
    t.later(13 * DAY)
    expect((await t.enter('ada')).id).toBe('ada')
    expect(await t.waited()).toEqual(['cy', 'dee'])
    await t.recheck()
    t.later(13 * DAY)
    await t.recheck()
    expect([await t.reached('ada'), await t.reached('cy')]).toEqual([200, 200])
    t.later(2 * DAY)
    // Ada has to come in again meanwhile, as she would each day.
    await t.recheck()
    expect(await t.reached('cy')).toBe(401)
    expect(await t.person('cy')).toMatchObject({ deactivatedBy: 'sso' })
    // Whoever comes later finds everything again, and whoever is new is not waited for.
    expect((await t.enter('dee')).id).toBe('dee')
    await t.enter('bob', undefined, NEW)
    expect(await t.waited()).toEqual([])
  })

  test('nobody is cut before an administrator came in, however long it takes', async () => {
    const t = await movedToSso()
    t.sso.does.refusesClient = true
    await t.recheck()
    expect((await t.enter('ada')).id).toBeNull()
    t.later(60 * DAY)
    await t.recheck()
    // Dee is nobody's administrator: that she can come in does not show that Ada can.
    t.sso.does.refusesClient = false
    expect((await t.enter('dee')).id).toBe('dee')
    await t.recheck()
    t.later(20 * DAY)
    await t.recheck()
    expect([await t.reached('ada'), await t.reached('cy')]).toEqual([200, 200])
  })

  test('nobody is cut while the SSO refuses Wica or does not answer; those of a directory are, like the others', async () => {
    const t = await movedToSso({ tokenHash: 'x', groups: {} })
    await t.enter('ada')
    await t.recheck()
    t.later(20 * DAY)
    for (const wrong of ['down', 'refusesClient'] as const) {
      t.sso.does[wrong] = true
      await t.recheck()
      expect(await t.reached('cy')).toBe(200)
      t.sso.does[wrong] = false
      t.later(60_000)
    }
    await t.recheck()
    expect([await t.reached('cy'), await t.reached('dee')]).toEqual([401, 401])
  })

  test('the administrators read why nobody comes in, in words they can act on', async () => {
    const t = await movedToSso()
    const why = async () => (await t.signIn?.trouble?.()) ?? null
    expect(await why()).toBeNull()
    t.sso.does.refusesClient = true
    await t.enter('ada')
    expect(await why()).toContain('WICA_SSO_CLIENT_SECRET')
    t.sso.does.refusesClient = false
    expect(await why()).toBeNull()
    t.sso.does.down = true
    expect(await why()).toContain('WICA_SSO_URL')
    t.sso.does.down = false
    t.later(60_000)
    expect(await why()).toBeNull()
    // An answer that proves nothing shows only when someone comes.
    t.sso.does.claims = { aud: 'other' }
    await t.enter('ada')
    expect(await why()).toContain(`${WICA}/auth/sso/callback`)
    t.sso.does.claims = {}
    t.sso.people.dee = unconfirmed('dee')
    expect((await t.enter('dee')).to).toContain('error=NoAccountFound')
    expect(await why()).toContain('email_verified')
    expect((await t.awaited()).byAddress).toBe(false)
    expect((await t.enter('ada')).id).toBe('ada')
    expect(await why()).toBeNull()
  })

  test('a stranger writes nothing of their own on the page of the administrators', async () => {
    const t = await movedToSso()
    t.sso.does.back = (to) => {
      to.searchParams.delete('code')
      to.searchParams.set('error', 'Call +33 1 23 45 67 89 at once')
    }
    await t.enter('eve')
    expect(await t.signIn?.trouble?.()).toContain('no reason')
    expect(await t.signIn?.trouble?.()).not.toContain('Call')
  })
})

describe('a link that ties an account to the SSO', () => {
  test('gives the account to whoever comes in with it, once, and from then on', async () => {
    const t = await movedToSso()
    t.sso.people.cy = unconfirmed('cy')
    const token = await t.link('cy')
    const read = await post(t.browser(), 'link/read', token)
    expect(await read.json()).toEqual({ kind: 'tie', email: null, name: 'Cy' })
    expect((await t.follow(token, 'cy')).id).toBe('cy')
    expect((await t.enter('cy')).id).toBe('cy')
    expect(await t.waited()).toEqual(['ada', 'dee'])
    expect((await t.follow(token, 'dee')).status).toBe(404)
  })

  test('works for the administrator, whose coming in then counts', async () => {
    const t = await movedToSso()
    t.sso.people.ada = unconfirmed('ada')
    expect((await t.enter('ada')).id).toBeNull()
    expect((await t.follow(await t.link('ada'), 'ada')).id).toBe('ada')
    expect((await t.awaited()).until).not.toBeNull()
  })

  test('gives back the access the SSO took for not coming, never the one its directory took', async () => {
    const t = await movedToSso()
    t.sso.people.cy = unconfirmed('cy')
    await t.enter('ada')
    await t.recheck()
    t.later(20 * DAY)
    await t.recheck()
    expect(await t.reached('cy')).toBe(401)
    expect((await t.awaited()).cut.map((it) => it.id)).toEqual(['cy', 'dee'])
    expect((await t.follow(await t.link('cy'), 'cy')).id).toBe('cy')
    const token = await t.link('dee')
    await t.stores.people.setDeactivated('dee', { at: new Date(), by: 'scim' })
    expect((await t.follow(token, 'dee')).id).toBeNull()
  })

  test('stays whole when the sign-in fails, and when that person has another account', async () => {
    const t = await movedToSso()
    t.sso.people.cy = unconfirmed('cy')
    const token = await t.link('cy')
    t.sso.does.claims = { aud: 'other' }
    expect((await t.follow(token, 'cy')).id).toBeNull()
    t.sso.does.claims = {}
    await t.enter('dee')
    const other = await t.follow(token, 'dee')
    expect([other.id, other.to]).toEqual([null, '/sign-in?error=OtherAccount'])
    expect((await t.follow(token, 'cy')).id).toBe('cy')
  })

  test('serves until it is too old, and lets nobody in without the SSO', async () => {
    const t = await movedToSso()
    const token = await t.link('cy')
    const plain = await t
      .browser()
      .fetch(
        new Request(`${WICA}/auth/sso/link`, { method: 'POST', body: JSON.stringify({ token }) }),
      )
    expect(plain.status).toBe(400)
    const tab = t.browser()
    await post(tab, 'link', token)
    expect(await t.wica.personOf(tab)).toBeNull()
    t.later(DAY)
    expect((await t.follow(token, 'cy')).status).toBe(404)
  })
})

test('someone the SSO opens no account to is told before a second one is made', async () => {
  const t = await movedToSso()
  t.sso.people.cy = unconfirmed('cy')
  const first = await t.enter('cy')
  expect([first.id, first.to]).toEqual([null, '/sign-in?error=NoAccountFound'])
  // They say that they are new.
  const { id } = await t.enter('cy', undefined, NEW)
  expect(id).not.toBeNull()
  expect(['ada', 'cy', 'dee']).not.toContain(id ?? '')
  expect((await t.enter('cy')).id).toBe(id)
  // Once every account from before is tied, there is nothing to tell.
  await t.enter('ada')
  await t.enter('dee')
  t.sso.people.gus = unconfirmed('gus')
  await t.follow(await t.link('cy'), 'gus')
  expect((await t.enter('bob')).id).not.toBeNull()
})
