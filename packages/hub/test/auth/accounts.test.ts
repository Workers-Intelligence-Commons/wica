import { describe, expect, test } from 'bun:test'
import { accountsSignIn } from '../../src/auth/adapters/accounts/method.ts'
import { postgresAccountsDatabase } from '../../src/auth/adapters/postgres/accounts.ts'
import { postgresAuthStores } from '../../src/auth/adapters/postgres/store.ts'
import { sqliteAccountsDatabase } from '../../src/auth/adapters/sqlite/accounts.ts'
import { type SignInDriver, signInMethodConformance } from '../../src/auth/conformance.ts'
import { authentication } from '../../src/auth/routes.ts'
import type { Email, EmailSender } from '../../src/email/port.ts'
import { databases } from '../storage.ts'
import { browserOf, HUB, testHub } from './harness.ts'

const secret = 'a-test-secret-of-at-least-thirty-two-characters'

const json = (path: string, body: unknown) =>
  new Request(`${HUB}/auth/methods/accounts${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const email = (who: string) => `${who}@example.com`

/** An email sender in place of the operator's provider: it keeps what it sends, or refuses. */
function outbox(working = true): EmailSender & { readonly sent: Email[]; link(): string } {
  const sent: Email[] = []
  return {
    sent,
    async send(message) {
      if (!working) return { ok: false, failure: { _tag: 'EmailUnavailable', cause: 'down' } }
      sent.push(message)
      return { ok: true, value: undefined }
    },
    /** The address in the last email. */
    link: () => sent.at(-1)?.text.match(/https?:\/\/\S+/u)?.[0] ?? '',
  }
}
const password = (who: string) => `${who}-long-password`

/** Signs `who` in with their password, creating their account the first time. */
async function passwordSignIn(browser: { fetch(r: Request): Promise<Response> }, who: string) {
  const signedIn = await browser.fetch(
    json('/sign-in/email', { email: email(who), password: password(who) }),
  )
  if (signedIn.status !== 401) return signedIn
  return browser.fetch(
    json('/sign-up/email', { email: email(who), password: password(who), name: who }),
  )
}

/** What the sign-in page reads of a hub with only `method`. */
async function views(method: ReturnType<typeof accountsSignIn>): Promise<unknown> {
  const { fetch } = await testHub([method])
  return (await fetch(new Request(`${HUB}/auth/methods`))).json()
}

/** The accounts' database on each dialect the hub runs (ADR 0009). */
const dialects = {
  SQLite: async () => sqliteAccountsDatabase((await databases.sqlite()).db),
  Postgres: async () => postgresAccountsDatabase((await databases.postgres()).db),
} as const

for (const [dialect, accountsDatabase] of Object.entries(dialects)) {
  signInMethodConformance(`accounts (password, on ${dialect})`, async () => {
    const method = accountsSignIn({ database: await accountsDatabase(), secret, hubUrl: HUB })
    const { hub, fetch } = await testHub([method])
    const driver: SignInDriver = {
      method,
      signIn: (_hub, browser, who) => passwordSignIn(browser, who),
      failedSignIn: (_hub, browser) =>
        browser.fetch(json('/sign-in/email', { email: email('ada'), password: 'wrong-password' })),
    }
    return { hub, browser: () => browserOf({ 'hub.test': fetch }), driver }
  })
}

describe('accounts', () => {
  test('keep their accounts on Postgres too', async () => {
    const { db } = await databases.postgres()
    const method = accountsSignIn({ database: postgresAccountsDatabase(db), secret, hubUrl: HUB })
    const stores = postgresAuthStores(db)
    const { routes } = authentication({
      stores,
      mode: { kind: 'hub', methods: [method] },
      now: () => new Date(),
    })
    const browser = browserOf({ 'hub.test': (r) => routes.fetch(r) })
    expect((await passwordSignIn(browser, 'ada')).status).toBe(200)
    const session = await browser.fetch(new Request(`${HUB}/auth/session`))
    expect(session.status).toBe(200)
  })
})

for (const [dialect, accountsDatabase] of Object.entries(dialects)) {
  describe(`accounts on ${dialect}`, () => {
    test('sign a person in with the link sent by email', async () => {
      const mail = outbox()
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        hubUrl: HUB,
        email: mail,
      })
      const { hub, fetch } = await testHub([method])
      const browser = browserOf({ 'hub.test': fetch })
      const asked = await browser.fetch(
        json('/sign-in/magic-link', { email: email('ada'), callbackURL: '/' }),
      )
      expect(asked.status).toBe(200)
      expect(mail.sent.map((m) => [m.to, m.subject])).toEqual([[email('ada'), 'Your sign-in link']])
      const opened = await browser.fetch(new Request(mail.link()))
      expect(new URL(opened.headers.get('location') ?? '', HUB).pathname).toBe('/')
      expect(await hub.personOf(browser)).not.toBeNull()
    })

    test('sign a new account in only once the link that confirms its address is opened', async () => {
      const mail = outbox()
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        hubUrl: HUB,
        email: mail,
      })
      const { hub, fetch } = await testHub([method])
      const browser = browserOf({ 'hub.test': fetch })
      await browser.fetch(
        json('/sign-up/email', { email: email('bob'), password: password('bob'), name: 'Bob' }),
      )
      expect(await hub.personOf(browser)).toBeNull()
      expect(mail.sent.map((m) => [m.to, m.subject])).toEqual([
        [email('bob'), 'Confirm your email address'],
      ])

      // Signing in before confirming is refused, and sends a new link in case the first was lost.
      const early = await browser.fetch(
        json('/sign-in/email', { email: email('bob'), password: password('bob') }),
      )
      expect(early.status).toBe(403)
      expect(await hub.personOf(browser)).toBeNull()
      expect(mail.sent).toHaveLength(2)

      await browser.fetch(new Request(mail.link()))
      expect(await hub.personOf(browser)).not.toBeNull()
    })

    test('let a person choose a new password from the link sent by email', async () => {
      const mail = outbox()
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        hubUrl: HUB,
        email: mail,
      })
      const { hub, fetch } = await testHub([method])
      const browser = browserOf({ 'hub.test': fetch })
      await browser.fetch(
        json('/sign-up/email', { email: email('cy'), password: password('cy'), name: 'Cy' }),
      )
      await browser.fetch(new Request(mail.link()))

      const stranger = browserOf({ 'hub.test': fetch })
      const asked = await stranger.fetch(
        json('/request-password-reset', { email: email('cy'), redirectTo: '/reset-password' }),
      )
      expect(asked.status).toBe(200)
      expect(mail.sent.at(-1)?.subject).toBe('Reset your password')
      const opened = await stranger.fetch(new Request(mail.link()))
      const landing = new URL(opened.headers.get('location') ?? '', HUB)
      expect(landing.pathname).toBe('/reset-password')
      const token = landing.searchParams.get('token') ?? ''
      expect(token).not.toBe('')
      const reset = await stranger.fetch(
        json('/reset-password', { token, newPassword: 'a-brand-new-password' }),
      )
      expect(reset.status).toBe(200)

      // The account's sessions ended, and only the new password signs in.
      expect(await hub.personOf(browser)).toBeNull()
      const old = await stranger.fetch(
        json('/sign-in/email', { email: email('cy'), password: password('cy') }),
      )
      expect(old.status).toBe(401)
      await stranger.fetch(
        json('/sign-in/email', { email: email('cy'), password: 'a-brand-new-password' }),
      )
      expect(await hub.personOf(stranger)).not.toBeNull()

      // An address with no account gets no email, and the answer does not tell.
      const before = mail.sent.length
      const unknown = await stranger.fetch(
        json('/request-password-reset', { email: email('nobody'), redirectTo: '/reset-password' }),
      )
      expect(unknown.status).toBe(200)
      expect(mail.sent).toHaveLength(before)
    })

    test('answer 503 when the email cannot be sent', async () => {
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        hubUrl: HUB,
        email: outbox(false),
      })
      const { fetch } = await testHub([method])
      const browser = browserOf({ 'hub.test': fetch })
      const asked = await browser.fetch(
        json('/sign-in/magic-link', { email: email('ada'), callbackURL: '/' }),
      )
      expect(asked.status).toBe(503)
    })

    test('tell the sign-in page whether links are sent by email', async () => {
      const database = await accountsDatabase()
      expect(await views(accountsSignIn({ database, secret, hubUrl: HUB }))).toEqual({
        mode: 'hub',
        methods: [{ id: 'accounts', label: 'Email', flow: 'accounts', emailLinks: false }],
      })
      expect(
        await views(accountsSignIn({ database, secret, hubUrl: HUB, email: outbox() })),
      ).toEqual({
        mode: 'hub',
        methods: [{ id: 'accounts', label: 'Email', flow: 'accounts', emailLinks: true }],
      })
      // Without a sender, there is no sign-in link and no reset.
      const { fetch } = await testHub([accountsSignIn({ database, secret, hubUrl: HUB })])
      const link = await fetch(json('/sign-in/magic-link', { email: email('ada') }))
      expect(link.status).toBe(404)
    })

    test('offer passkeys to a signed-in account', async () => {
      const method = accountsSignIn({ database: await accountsDatabase(), secret, hubUrl: HUB })
      const { fetch } = await testHub([method])
      const browser = browserOf({ 'hub.test': fetch })
      await passwordSignIn(browser, 'ada')
      const options = await browser.fetch(
        new Request(`${HUB}/auth/methods/accounts/passkey/generate-register-options`),
      )
      expect(options.status).toBe(200)
      const body = (await options.json()) as { challenge?: string; rp?: { name?: string } }
      expect(body.rp?.name).toBe('Wica')
      expect(typeof body.challenge).toBe('string')
      const anonymous = browserOf({ 'hub.test': fetch })
      const refused = await anonymous.fetch(
        new Request(`${HUB}/auth/methods/accounts/passkey/generate-register-options`),
      )
      expect(refused.status).toBe(401)
    })
  })
}
