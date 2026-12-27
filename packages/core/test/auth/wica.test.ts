// Coming in by Wica itself (ADR 0081): a link by email, a password, a passkey, and what changes them.

import { beforeEach, describe, expect, test } from 'bun:test'
import type { ApiError, LinkView, WayInView } from '@workers-intelligence-commons/wica-client/api'
import { scryptPasswords } from '../../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../../src/auth/adapters/wica/sign-in.ts'
import { signInConformance } from '../../src/auth/conformance.ts'
import { hashToken } from '../../src/auth/tokens.ts'
import type { Email } from '../../src/email/port.ts'
import { ok } from '../../src/result.ts'
import { browserOf, testWica, WICA } from './harness.ts'
import { SoftDevice } from './soft-passkey.ts'

const GOOD = 'paper boats on a river'
const OTHER = 'lanterns over the harbour'
const MINUTE = 60_000

/** A server whose clock the test moves, and whose emails it reads. */
async function open(options: { emails?: boolean; signUp?: 'open' | 'invitation' } = {}) {
  let at = new Date('2026-12-20T10:00:00Z').getTime()
  const sent: Email[] = []
  const state = { emails: options.emails ?? true }
  const sender = {
    check: async () => ok(undefined),
    send: async (email: Email) => {
      sent.push(email)
      return ok(undefined)
    },
  }
  const now = () => new Date(at)
  const t = await testWica(
    (stores) =>
      wicaSignIn({
        stores,
        now,
        interfaceAddress: WICA,
        email: () => (state.emails ? (sender as never) : null),
        passwords: scryptPasswords,
      }),
    now,
    options.signUp ? { signUp: options.signUp } : {},
  )
  const browser = () => browserOf({ 'wica.test': t.fetch })
  type Tab = ReturnType<typeof browser>
  const post = (tab: Tab, step: string, body: unknown = {}) =>
    tab.fetch(
      new Request(`${WICA}/auth/wica/${step}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  /** The token of the link in the last email to `to`, once it left. */
  const linkTo = async (to: string) => {
    for (let i = 0; i < 200 && !sent.some((it) => it.to === to); i++) await Bun.sleep(5)
    const email = sent.findLast((it) => it.to === to)
    return /\/enter#(\S+)/u.exec(email?.text ?? '')?.[1] ?? null
  }
  const byLink = async (tab: Tab, email: string, name?: string) => {
    at += MINUTE
    sent.length = 0
    expect((await post(tab, 'link', { email })).status).toBe(202)
    const token = await linkTo(email)
    if (token === null) throw new Error(`no link went to ${email}`)
    return post(tab, 'link/enter', { token, name })
  }
  const passkey = async (tab: Tab, device: SoftDevice, name = 'Laptop') => {
    const asked = await post(tab, 'passkey/new')
    if (asked.status !== 200) return asked
    return post(tab, 'passkey/add', { response: device.create(await asked.json()), name })
  }
  const byPasskey = async (
    tab: Tab,
    device: SoftDevice,
    change?: Parameters<SoftDevice['get']>[1],
  ) => {
    const asked = await (await post(tab, 'passkey/options')).json()
    return post(tab, 'passkey/enter', { response: device.get(asked, change) })
  }
  return {
    ...t,
    sent,
    state,
    browser,
    post,
    linkTo,
    byLink,
    passkey,
    byPasskey,
    who: t.wica.personOf,
    later: (ms: number) => void (at += ms),
  }
}
type Open = Awaited<ReturnType<typeof open>>

const tag = async (response: Response) => ((await response.json()) as ApiError).error
const account = (email: string, name: string, password = GOOD) => ({ email, name, password })

signInConformance('of Wica, by link', async () => {
  const t = await open()
  return {
    wica: t.wica,
    browser: t.browser,
    driver: {
      way: 'wica',
      enter: (browser, who) => t.byLink(browser as never, `${who}@example.org`, who),
      fail: (browser) => t.post(browser as never, 'link/enter', { token: 'guessed', name: 'Ada' }),
    },
  }
})

signInConformance('of Wica, by password', async () => {
  const t = await open({ emails: false })
  return {
    wica: t.wica,
    browser: t.browser,
    driver: {
      way: 'wica',
      enter: (browser, who) =>
        t.post(browser as never, 'password/create', account(`${who}@example.org`, who)),
      fail: (browser) =>
        t.post(browser as never, 'password/enter', { email: 'ada@example.org', password: GOOD }),
    },
  }
})

describe('a link by email', () => {
  let t: Open
  beforeEach(async () => void (t = await open()))

  test('confirms the address of a new person, who gives their name, and serves once', async () => {
    const [ada, thief] = [t.browser(), t.browser()]
    await t.post(ada, 'link', { email: ' Ada@Example.org ' })
    const token = (await t.linkTo('ada@example.org')) ?? ''
    // A mail server that opens the link uses nothing up.
    for (let i = 0; i < 2; i++) {
      const read = (await (await t.post(thief, 'link/read', { token })).json()) as LinkView
      expect(read).toEqual({ kind: 'enter', email: 'ada@example.org', name: null })
    }
    expect(await tag(await t.post(ada, 'link/enter', { token }))).toBe('InvalidName')
    expect((await t.post(ada, 'link/enter', { token, name: 'Ada' })).status).toBe(204)
    const id = (await t.who(ada)) ?? ''
    expect(await t.stores.people.get(id)).toMatchObject({
      value: { name: 'Ada', email: 'ada@example.org' },
    })
    expect(await tag(await t.post(thief, 'link/enter', { token, name: 'Eve' }))).toBe('LinkEnded')
    expect(await t.who(thief)).toBeNull()
  })

  test('ends after half an hour, and once the address changed', async () => {
    const ada = t.browser()
    await t.byLink(ada, 'ada@example.org', 'Ada')
    t.later(2 * MINUTE)
    await t.post(ada, 'link', { email: 'ada@example.org' })
    const old = await t.linkTo('ada@example.org')
    t.later(30 * MINUTE)
    expect(await tag(await t.post(ada, 'link/enter', { token: old }))).toBe('LinkEnded')
    t.sent.length = 0
    await t.post(ada, 'link', { email: 'ada@example.org' })
    const before = await t.linkTo('ada@example.org')
    const id = (await t.who(ada)) ?? ''
    await t.stores.people.setEmail(id, 'ada@new.example')
    expect(await tag(await t.post(t.browser(), 'link/enter', { token: before }))).toBe('LinkEnded')
  })

  test('answers the same for an address with an account, without one, and not invited', async () => {
    const strict = await open({ signUp: 'invitation' })
    await strict.stores.people.create({ id: 'boss', name: 'Boss', at: new Date() })
    await strict.orgs.setInstanceAdmin('boss', true)
    const invited = { email: 'ada@example.org', invitedBy: 'boss', invitedAt: new Date() }
    await strict.stores.signUp.invite(invited)
    await strict.byLink(strict.browser(), 'ada@example.org', 'Ada')
    strict.later(2 * MINUTE)
    const answers = []
    for (const email of ['ada@example.org', 'eve@example.org']) {
      const answer = await strict.post(strict.browser(), 'link', { email })
      answers.push([answer.status, await answer.text()])
    }
    expect(answers).toEqual([
      [202, ''],
      [202, ''],
    ])
    // The owner of the mailbox alone learns that there is no account, and gets no link.
    expect(await strict.linkTo('eve@example.org')).toBeNull()
    expect(strict.sent.some((it) => it.to === 'eve@example.org')).toBe(true)
    expect(await strict.wica.countPeople()).toBe(2)
  })

  test('sends one email a minute at most to an address, and says nothing of it', async () => {
    const tab = t.browser()
    for (let i = 0; i < 3; i++)
      expect((await t.post(tab, 'link', { email: 'ada@example.org' })).status).toBe(202)
    await t.linkTo('ada@example.org')
    await Bun.sleep(50)
    expect(t.sent).toHaveLength(1)
  })

  test('a form of another site signs nobody in', async () => {
    await t.post(t.browser(), 'link', { email: 'ada@example.org' })
    const token = await t.linkTo('ada@example.org')
    const forged = new Request(`${WICA}/auth/wica/link/enter`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ token, name: 'Eve' }),
    })
    expect((await t.browser().fetch(forged)).status).toBe(400)
  })
})

describe('a password', () => {
  let t: Open
  beforeEach(async () => void (t = await open({ emails: false })))

  test('is refused when it is short, common, or made of what is known', async () => {
    const tab = t.browser()
    for (const password of ['short', 'passwordpassword', 'Ada@Example.org 1', 'aaaaaaaaaaaaaaaaaa'])
      expect(
        await tag(
          await t.post(tab, 'password/create', account('ada@example.org', 'Ada', password)),
        ),
      ).toBe('PasswordRefused')
    expect(await t.wica.countPeople()).toBe(0)
  })

  test('brings its person back, and tells nothing of an address', async () => {
    await t.post(t.browser(), 'password/create', account('ada@example.org', 'Ada'))
    const back = t.browser()
    const known = await t.post(back, 'password/enter', {
      email: 'ada@example.org',
      password: OTHER,
    })
    const unknown = await t.post(back, 'password/enter', { email: 'eve@x.org', password: OTHER })
    expect([known.status, await known.json()]).toEqual([unknown.status, await unknown.json()])
    const right = { email: 'ADA@example.org', password: GOOD }
    expect((await t.post(back, 'password/enter', right)).status).toBe(204)
    expect(await t.who(back)).not.toBeNull()
  })

  test('two people who typed one address have two accounts, each with its password', async () => {
    const [ada, eve] = [t.browser(), t.browser()]
    await t.post(ada, 'password/create', account('ada@example.org', 'Ada'))
    // The answer is the one a free address gets, so it says nothing of Ada's account.
    const second = await t.post(eve, 'password/create', account('ada@example.org', 'Eve', OTHER))
    expect(second.status).toBe(204)
    const [adaId, eveId] = [await t.who(ada), await t.who(eve)]
    expect(eveId).not.toBe(adaId)
    const back = t.browser()
    await t.post(back, 'password/enter', { email: 'ada@example.org', password: GOOD })
    expect(await t.who(back)).toBe(adaId)
  })

  test('wrong ones make the next try wait, then stop until the person comes in another way', async () => {
    await t.post(t.browser(), 'password/create', account('ada@example.org', 'Ada'))
    const id = await t.stores.passwords.ofAddress('ada@example.org')
    const personId = (id.ok && id.value[0]?.personId) || ''
    const tryIt = (password: string) =>
      t.post(t.browser(), 'password/enter', { email: 'ada@example.org', password })
    for (let i = 0; i < 5; i++) expect(await tag(await tryIt(`wrong ${i}`))).toBe('WrongPassword')
    // The right one waits too, so that waiting tells nothing.
    expect(await tag(await tryIt(GOOD))).toBe('TooManyTries')
    t.later(2 * MINUTE)
    expect((await tryIt(GOOD)).status).toBe(204)
    for (let i = 0; i < 100; i++) {
      t.later(61 * MINUTE)
      expect((await tryIt(`wrong ${i}`)).status).toBe(401)
    }
    t.later(24 * 60 * MINUTE)
    expect(await tag(await tryIt(GOOD))).toBe('TooManyTries')
    const made = await t.signIn?.linkFor?.(personId)
    if (!made?.ok) throw new Error('no link')
    const token = new URL(made.value.url).hash.slice(1)
    const tab = t.browser()
    expect((await t.post(tab, 'link/enter', { token })).status).toBe(204)
    expect(await t.who(tab)).toBe(personId)
    expect((await tryIt(GOOD)).status).toBe(204)
  }, 60_000)

  test('changing it takes a recent sign-in or the current one, and signs the others out', async () => {
    const [here, there] = [t.browser(), t.browser()]
    await t.post(here, 'password/create', account('ada@example.org', 'Ada'))
    await t.post(there, 'password/enter', { email: 'ada@example.org', password: GOOD })
    const id = await t.who(here)
    t.later(20 * MINUTE)
    expect(await tag(await t.post(here, 'password/set', { password: OTHER }))).toBe('SignInAgain')
    const wrong = { password: OTHER, current: 'not this one at all' }
    expect(await tag(await t.post(here, 'password/set', wrong))).toBe('WrongPassword')
    const right = { password: OTHER, current: GOOD }
    expect((await t.post(here, 'password/set', right)).status).toBe(204)
    expect(await t.who(here)).toBe(id)
    expect(await t.who(there)).toBeNull()
    const old = { email: 'ada@example.org', password: GOOD }
    expect((await t.post(there, 'password/enter', old)).status).toBe(401)
  })

  test('made before emails were set still signs in, and its address is then confirmed', async () => {
    const ada = t.browser()
    await t.post(ada, 'password/create', account('ada@example.org', 'Ada'))
    const id = (await t.who(ada)) ?? ''
    t.state.emails = true
    const view = (await (await t.fetch(new Request(`${WICA}/auth/way`))).json()) as WayInView
    expect(view).toMatchObject({ emailLinks: true })
    // New accounts are made by a link from now on.
    const late = await t.post(t.browser(), 'password/create', account('bob@example.org', 'Bob'))
    expect(await tag(late)).toBe('NotOffered')
    const back = t.browser()
    await t.post(back, 'password/enter', { email: 'ada@example.org', password: GOOD })
    expect(await t.who(back)).toBe(id)
    expect((await t.post(back, 'email', { email: 'ada@example.org' })).status).toBe(202)
    const token = await t.linkTo('ada@example.org')
    // In another browser, nobody is signed in to take the address; nor may someone else take it.
    expect(await tag(await t.post(t.browser(), 'link/confirm', { token }))).toBe('Unauthenticated')
    const eve = t.browser()
    await t.byLink(eve, 'eve@example.org', 'Eve')
    expect(await tag(await t.post(eve, 'link/confirm', { token }))).toBe('OtherPerson')
    expect((await t.post(back, 'link/confirm', { token })).status).toBe(204)
    expect(await t.stores.people.byEmail('ada@example.org')).toEqual({ ok: true, value: id })
  })
})

describe('a passkey', () => {
  let t: Open
  let device: SoftDevice
  beforeEach(async () => {
    t = await open()
    device = new SoftDevice(WICA)
  })

  test('brings its person back, and what it signed serves once', async () => {
    const ada = t.browser()
    await t.byLink(ada, 'ada@example.org', 'Ada')
    expect((await t.passkey(ada, device)).status).toBe(201)
    const back = t.browser()
    const asked = await (await t.post(back, 'passkey/options')).json()
    const response = device.get(asked)
    expect((await t.post(back, 'passkey/enter', { response })).status).toBe(204)
    expect(await t.who(back)).toBe(await t.who(ada))
    expect(await tag(await t.post(t.browser(), 'passkey/enter', { response }))).toBe(
      'PasskeyRefused',
    )
  })

  test('is refused from another site, for a challenge too old, and once copied', async () => {
    const ada = t.browser()
    await t.byLink(ada, 'ada@example.org', 'Ada')
    await t.passkey(ada, device)
    const tab = t.browser()
    expect(await tag(await t.byPasskey(tab, device, { origin: 'https://evil.test' }))).toBe(
      'PasskeyRefused',
    )
    const asked = await (await t.post(tab, 'passkey/options')).json()
    t.later(6 * MINUTE)
    expect(await tag(await t.post(tab, 'passkey/enter', { response: device.get(asked) }))).toBe(
      'PasskeyRefused',
    )
    expect((await t.byPasskey(tab, device, { counter: 9 })).status).toBe(204)
    expect(await tag(await t.byPasskey(t.browser(), device, { counter: 3 }))).toBe('PasskeyRefused')
  })

  test('nobody has any more says so, and one more takes a recent sign-in', async () => {
    const ada = t.browser()
    await t.byLink(ada, 'ada@example.org', 'Ada')
    await t.passkey(ada, device)
    const id = device.ids[0] ?? ''
    t.later(20 * MINUTE)
    expect(await tag(await t.passkey(ada, new SoftDevice(WICA)))).toBe('SignInAgain')
    // The passkey itself proves who it is.
    expect((await t.byPasskey(ada, device)).status).toBe(204)
    expect((await t.passkey(ada, new SoftDevice(WICA), 'Phone')).status).toBe(201)
    const path = `${WICA}/auth/ways/passkeys/${encodeURIComponent(id)}`
    expect((await ada.fetch(new Request(path, { method: 'DELETE' }))).status).toBe(204)
    expect(await tag(await t.byPasskey(t.browser(), device))).toBe('NotFound')
  })

  test('the last way in stays, unless a link can still be emailed', async () => {
    const plain = await open({ emails: false })
    const ada = plain.browser()
    await plain.post(ada, 'password/create', account('ada@example.org', 'Ada'))
    const remove = (path: string) =>
      ada.fetch(new Request(`${WICA}/auth/ways/${path}`, { method: 'DELETE' }))
    expect(await tag(await remove('password'))).toBe('LastWayIn')
    await plain.passkey(ada, device)
    expect((await remove('password')).status).toBe(204)
    expect(await tag(await remove(`passkeys/${device.ids[0]}`))).toBe('LastWayIn')
    const bob = t.browser()
    await t.byLink(bob, 'bob@example.org', 'Bob')
    await t.passkey(bob, new SoftDevice(WICA))
    const ways = (await (await bob.fetch(new Request(`${WICA}/auth/ways`))).json()) as {
      passkeys: { id: string }[]
    }
    const last = `${WICA}/auth/ways/passkeys/${ways.passkeys[0]?.id}`
    expect((await bob.fetch(new Request(last, { method: 'DELETE' }))).status).toBe(204)
  })
})

describe('who may create an account (ADR 0036)', () => {
  for (const emails of [true, false])
    test(`only whom an administrator invited, once there is one, ${emails ? 'by link' : 'by password'}`, async () => {
      const t = await open({ emails, signUp: 'invitation' })
      const enter = async (who: string) => {
        const tab = t.browser()
        const email = `${who}@example.org`
        if (emails) await t.byLink(tab, email, who).catch(() => undefined)
        else await t.post(tab, 'password/create', account(email, who))
        return t.who(tab)
      }
      // A fresh Wica lets its first person in, and makes nobody administrator by that.
      const founder = await enter('founder')
      expect(founder).not.toBeNull()
      const viewer = await t.orgs.viewer(founder ?? '')
      expect(viewer.ok && viewer.value.instanceAdmin).toBe(false)
      await t.orgs.setInstanceAdmin(founder ?? '', true)
      expect(await enter('stranger')).toBeNull()
      await t.stores.signUp.invite({
        email: 'Guest@Example.org',
        invitedBy: founder ?? '',
        invitedAt: new Date(),
      })
      expect(await enter('guest')).not.toBeNull()
      expect(await t.stores.signUp.invited('guest@example.org')).toEqual({ ok: true, value: false })
      expect(await t.wica.countPeople()).toBe(2)
    })
})

test('a stored link is of no use to whoever reads the database', async () => {
  const t = await open()
  await t.post(t.browser(), 'link', { email: 'ada@example.org' })
  const token = (await t.linkTo('ada@example.org')) ?? ''
  const hash = await hashToken(token)
  expect(await tag(await t.post(t.browser(), 'link/enter', { token: hash, name: 'Eve' }))).toBe(
    'LinkEnded',
  )
})
