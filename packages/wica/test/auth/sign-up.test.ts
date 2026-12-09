// Who may create an account on an instance (ADR 0036): the administrators' sign-up rule, the
// invitations it keeps, and the first person of a fresh instance, who becomes its administrator.

import { describe, expect, test } from 'bun:test'
import { accountsSignIn } from '../../src/auth/adapters/accounts/method.ts'
import { oidcSignIn } from '../../src/auth/adapters/oauth-client/presets.ts'
import { sqliteAccountsDatabase } from '../../src/auth/adapters/sqlite/accounts.ts'
import { authUsers } from '../../src/auth/adapters/sqlite/schema.ts'
import type { Identity, SignUpMode } from '../../src/auth/port.ts'
import { fakeProvider, fetchFrom, type Who } from './fake-provider.ts'
import { databases } from '../storage.ts'
import { browserOf, type Site, testWica, WICA } from './harness.ts'

const secret = 'a-test-secret-of-at-least-thirty-two-characters'

const signUpRequest = (email: string) =>
  new Request(`${WICA}/auth/methods/accounts/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'a-long-enough-password', name: email.split('@')[0] }),
  })

/** A fresh server with Wica's own accounts, no email, and the sign-up rule `mode`. */
async function fresh(mode: SignUpMode, firstAdmins?: readonly Identity[]) {
  const accounts = (await databases.sqlite()).db
  const t = await testWica(
    [accountsSignIn({ database: sqliteAccountsDatabase(accounts), secret, wicaUrl: WICA })],
    () => new Date(),
    { mode, ...(firstAdmins ? { firstAdmins } : {}) },
  )
  return { ...t, accounts }
}

/** Signs `email` up in a new browser; the answer, and the person the browser then signs in. */
async function signUp(t: Awaited<ReturnType<typeof fresh>>, email: string) {
  const browser = browserOf({ 'wica.test': t.fetch })
  const answer = await browser.fetch(signUpRequest(email))
  return { answer, person: await t.wica.personOf(browser) }
}

const isAdmin = async (t: Awaited<ReturnType<typeof fresh>>, personId: string | null) => {
  const viewer = await t.orgs.viewer(personId ?? '')
  return viewer.ok && viewer.value.instanceAdmin
}

describe("Wica's own accounts", () => {
  test('the first person of a fresh instance gets in and becomes its administrator; a stranger does not', async () => {
    const t = await fresh('invitation')
    const first = await signUp(t, 'founder@example.com')
    expect(first.answer.status).toBe(200)
    expect(first.person).not.toBeNull()
    expect(await isAdmin(t, first.person)).toBe(true)

    const stranger = await signUp(t, 'stranger@example.com')
    expect(stranger.answer.status).toBe(403)
    expect(await stranger.answer.json()).toMatchObject({ error: 'SignUpClosed' })
    expect(stranger.person).toBeNull()
    // The refusal came before Better Auth made a user: no account is left behind.
    expect((await t.accounts.select().from(authUsers)).map((u) => u.email)).toEqual([
      'founder@example.com',
    ])
    expect(await t.wica.countPeople()).toBe(1)
  })

  test('an invited address gets in once, in any case, and does not become an administrator', async () => {
    const t = await fresh('invitation')
    const founder = await signUp(t, 'founder@example.com')
    await t.stores.signUp.invite({
      email: 'Guest@Example.com',
      invitedBy: founder.person ?? '',
      invitedAt: new Date(),
    })
    const guest = await signUp(t, 'guest@example.COM')
    expect(guest.answer.status).toBe(200)
    expect(guest.person).not.toBeNull()
    expect(await isAdmin(t, guest.person)).toBe(false)
    // The invitation served: it is gone.
    expect(await t.stores.signUp.invited('guest@example.com')).toEqual({ ok: true, value: false })
  })

  test('an open instance lets anyone in, and only its first person administers it', async () => {
    const t = await fresh('open')
    const founder = await signUp(t, 'founder@example.com')
    const anyone = await signUp(t, 'anyone@example.com')
    expect(anyone.answer.status).toBe(200)
    expect(await isAdmin(t, founder.person)).toBe(true)
    expect(await isAdmin(t, anyone.person)).toBe(false)
  })

  test('when the configuration names first admins, the first person is not let in nor made one', async () => {
    const t = await fresh('invitation', [{ provider: 'github', subject: '12345' }])
    const first = await signUp(t, 'first@example.com')
    expect(first.answer.status).toBe(403)
    expect(await t.wica.countPeople()).toBe(0)

    const open = await fresh('open', [{ provider: 'github', subject: '12345' }])
    const someone = await signUp(open, 'someone@example.com')
    expect(someone.answer.status).toBe(200)
    expect(await isAdmin(open, someone.person)).toBe(false)
  })
})

/** A server with an OIDC provider whose people come with a confirmed address. */
async function providerWica(mode: SignUpMode, firstAdmins?: readonly Identity[]) {
  const provider = await fakeProvider({
    issuer: 'https://idp.test',
    clientId: 'client-1',
    claims: (who) => ({ email: `${who}@example.com`, email_verified: true }),
  })
  const method = oidcSignIn({
    id: 'corp',
    label: 'Corp',
    issuer: 'https://idp.test',
    clientId: 'client-1',
    clientSecret: 'secret',
    fetch: fetchFrom({ 'idp.test': provider }),
  })
  const t = await testWica([method], () => new Date(), {
    mode,
    ...(firstAdmins ? { firstAdmins } : {}),
  })
  // Someone is already in, so that nobody here is the instance's first person.
  await t.stores.people.create({ id: 'earlier', name: 'Earlier', at: new Date() })
  const sites: Record<string, Site> = { 'idp.test': provider, 'wica.test': t.fetch }
  const signIn = async (who: Who) => {
    const browser = browserOf(sites)
    const start = await browser.fetch(new Request(`${WICA}/auth/methods/corp/start`))
    const authorize = new URL(start.headers.get('location') ?? '')
    authorize.searchParams.set('who', who)
    // The provider sends the browser back to Wica, whose answer is the last step here.
    const back = await browser.fetch(new Request(authorize))
    const last = await browser.fetch(new Request(new URL(back.headers.get('location') ?? '')))
    return { last, person: await t.wica.personOf(browser) }
  }
  return { t, signIn }
}

describe('a first sign-in through a provider', () => {
  test('is refused when the address is not invited, and sent back to the sign-in page', async () => {
    const { t, signIn } = await providerWica('invitation')
    const { last, person } = await signIn('ada')
    expect(person).toBeNull()
    expect(last.headers.get('location')).toContain('error=SignUpClosed')
    expect(await t.wica.countPeople()).toBe(1)
  })

  test('is let in when the confirmed address is invited', async () => {
    const { t, signIn } = await providerWica('invitation')
    await t.stores.signUp.invite({
      email: 'ada@example.com',
      invitedBy: 'earlier',
      invitedAt: new Date(),
    })
    const { person } = await signIn('ada')
    expect(person).not.toBeNull()
    expect(await t.wica.countPeople()).toBe(2)
  })

  test('is let in for an identity the configuration names as a first admin', async () => {
    const { signIn } = await providerWica('invitation', [{ provider: 'corp', subject: 'sub-bob' }])
    expect((await signIn('bob')).person).not.toBeNull()
    expect((await signIn('ada')).person).toBeNull()
  })
})
