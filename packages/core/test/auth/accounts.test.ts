import { describe, expect, test } from 'bun:test'
import { postgresOrgStore } from '../../src/orgs/adapters/postgres/store.ts'
import { accountsSignIn } from '../../src/auth/adapters/accounts/method.ts'
import { postgresAccountsDatabase } from '../../src/auth/adapters/postgres/accounts.ts'
import { postgresAuthStores } from '../../src/auth/adapters/postgres/store.ts'
import { sqliteAccountsDatabase } from '../../src/auth/adapters/sqlite/accounts.ts'
import { type SignInDriver, signInMethodConformance } from '../../src/auth/conformance.ts'
import { authentication } from '../../src/auth/routes.ts'
import type { Email, EmailSender } from '../../src/email/port.ts'
import { databases } from '../storage.ts'
import { browserOf, WICA, testWica } from './harness.ts'

const secret = 'a-test-secret-of-at-least-thirty-two-characters'

const json = (path: string, body: unknown) =>
  new Request(`${WICA}/auth/methods/accounts${path}`, {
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
    check: async () => ({ ok: true, value: undefined }),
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

/** What the sign-in page reads of a server with only `method`. */
async function views(method: ReturnType<typeof accountsSignIn>): Promise<unknown> {
  const { fetch } = await testWica([method])
  return (await fetch(new Request(`${WICA}/auth/methods`))).json()
}

/** The accounts' database on each dialect Wica runs (ADR 0009). */
const dialects = {
  SQLite: async () => sqliteAccountsDatabase((await databases.sqlite()).db),
  Postgres: async () => postgresAccountsDatabase((await databases.postgres()).db),
} as const

for (const [dialect, accountsDatabase] of Object.entries(dialects)) {
  signInMethodConformance(`accounts (password, on ${dialect})`, async () => {
    const method = accountsSignIn({ database: await accountsDatabase(), secret, wicaUrl: WICA })
    const { wica, fetch } = await testWica([method])
    const driver: SignInDriver = {
      method,
      signIn: (_wica, browser, who) => passwordSignIn(browser, who),
      failedSignIn: (_wica, browser) =>
        browser.fetch(json('/sign-in/email', { email: email('ada'), password: 'wrong-password' })),
    }
    return { wica, browser: () => browserOf({ 'wica.test': fetch }), driver }
  })
}

describe('accounts', () => {
  test('keep their accounts on Postgres too', async () => {
    const { db } = await databases.postgres()
    const method = accountsSignIn({ database: postgresAccountsDatabase(db), secret, wicaUrl: WICA })
    const stores = postgresAuthStores(db)
    const { routes } = authentication({
      stores,
      // A fresh instance without an administrator lets its first person create an account.
      orgs: postgresOrgStore(db),
      mode: { kind: 'sign-in', methods: [method] },
      now: () => new Date(),
    })
    const browser = browserOf({ 'wica.test': (r) => routes.fetch(r) })
    expect((await passwordSignIn(browser, 'ada')).status).toBe(200)
    const session = await browser.fetch(new Request(`${WICA}/auth/session`))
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
        wicaUrl: WICA,
        email: () => mail,
      })
      const { wica, fetch } = await testWica([method])
      const browser = browserOf({ 'wica.test': fetch })
      const asked = await browser.fetch(
        json('/sign-in/magic-link', { email: email('ada'), callbackURL: '/' }),
      )
      expect(asked.status).toBe(200)
      expect(mail.sent.map((m) => [m.to, m.subject])).toEqual([[email('ada'), 'Your sign-in link']])
      const opened = await browser.fetch(new Request(mail.link()))
      expect(new URL(opened.headers.get('location') ?? '', WICA).pathname).toBe('/')
      expect(await wica.personOf(browser)).not.toBeNull()
    })

    test('sign a new account in only once the link that confirms its address is opened', async () => {
      const mail = outbox()
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        wicaUrl: WICA,
        email: () => mail,
      })
      const { wica, fetch } = await testWica([method])
      const browser = browserOf({ 'wica.test': fetch })
      await browser.fetch(
        json('/sign-up/email', { email: email('bob'), password: password('bob'), name: 'Bob' }),
      )
      expect(await wica.personOf(browser)).toBeNull()
      expect(mail.sent.map((m) => [m.to, m.subject])).toEqual([
        [email('bob'), 'Confirm your email address'],
      ])

      // Signing in before confirming is refused, and sends a new link in case the first was lost.
      const early = await browser.fetch(
        json('/sign-in/email', { email: email('bob'), password: password('bob') }),
      )
      expect(early.status).toBe(403)
      expect(await wica.personOf(browser)).toBeNull()
      expect(mail.sent).toHaveLength(2)

      await browser.fetch(new Request(mail.link()))
      expect(await wica.personOf(browser)).not.toBeNull()
    })

    test('let a person choose a new password from the link sent by email', async () => {
      const mail = outbox()
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        wicaUrl: WICA,
        email: () => mail,
      })
      const { wica, fetch } = await testWica([method])
      const browser = browserOf({ 'wica.test': fetch })
      await browser.fetch(
        json('/sign-up/email', { email: email('cy'), password: password('cy'), name: 'Cy' }),
      )
      await browser.fetch(new Request(mail.link()))

      const stranger = browserOf({ 'wica.test': fetch })
      const asked = await stranger.fetch(
        json('/request-password-reset', { email: email('cy'), redirectTo: '/reset-password' }),
      )
      expect(asked.status).toBe(200)
      expect(mail.sent.at(-1)?.subject).toBe('Reset your password')
      const opened = await stranger.fetch(new Request(mail.link()))
      const landing = new URL(opened.headers.get('location') ?? '', WICA)
      expect(landing.pathname).toBe('/reset-password')
      const token = landing.searchParams.get('token') ?? ''
      expect(token).not.toBe('')
      const reset = await stranger.fetch(
        json('/reset-password', { token, newPassword: 'a-brand-new-password' }),
      )
      expect(reset.status).toBe(200)

      // The account's sessions ended, and only the new password signs in.
      expect(await wica.personOf(browser)).toBeNull()
      const old = await stranger.fetch(
        json('/sign-in/email', { email: email('cy'), password: password('cy') }),
      )
      expect(old.status).toBe(401)
      await stranger.fetch(
        json('/sign-in/email', { email: email('cy'), password: 'a-brand-new-password' }),
      )
      expect(await wica.personOf(stranger)).not.toBeNull()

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
        wicaUrl: WICA,
        email: () => outbox(false),
      })
      const { fetch } = await testWica([method])
      const browser = browserOf({ 'wica.test': fetch })
      const asked = await browser.fetch(
        json('/sign-in/magic-link', { email: email('ada'), callbackURL: '/' }),
      )
      expect(asked.status).toBe(503)
    })

    test('tell the sign-in page whether links are sent by email', async () => {
      const database = await accountsDatabase()
      expect(await views(accountsSignIn({ database, secret, wicaUrl: WICA }))).toEqual({
        mode: 'sign-in',
        methods: [
          { id: 'accounts', label: 'Email and password', flow: 'accounts', emailLinks: false },
        ],
      })
      const mail = outbox()
      expect(
        await views(accountsSignIn({ database, secret, wicaUrl: WICA, email: () => mail })),
      ).toEqual({
        mode: 'sign-in',
        methods: [
          { id: 'accounts', label: 'Email and password', flow: 'accounts', emailLinks: true },
        ],
      })
      // Without a sender, there is no sign-in link and no reset.
      const { fetch } = await testWica([accountsSignIn({ database, secret, wicaUrl: WICA })])
      const link = await fetch(json('/sign-in/magic-link', { email: email('ada') }))
      expect(link.status).toBe(404)
    })

    test('send links as soon as email is set, and stop once it is removed', async () => {
      const mail = outbox()
      let sender: EmailSender | null = null
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        wicaUrl: WICA,
        email: () => sender,
      })
      const { fetch } = await testWica([method])
      const ask = () =>
        fetch(json('/sign-in/magic-link', { email: email('ada'), callbackURL: '/' }))
      expect((await ask()).status).toBe(404)
      sender = mail
      expect((await ask()).status).toBe(200)
      expect(mail.sent).toHaveLength(1)
      sender = null
      expect((await ask()).status).toBe(404)
    })

    test('offer passkeys to a signed-in account', async () => {
      const method = accountsSignIn({ database: await accountsDatabase(), secret, wicaUrl: WICA })
      const { fetch } = await testWica([method])
      const browser = browserOf({ 'wica.test': fetch })
      await passwordSignIn(browser, 'ada')
      const options = await browser.fetch(
        new Request(`${WICA}/auth/methods/accounts/passkey/generate-register-options`),
      )
      expect(options.status).toBe(200)
      const body = (await options.json()) as { challenge?: string; rp?: { name?: string } }
      expect(body.rp?.name).toBe('Wica')
      expect(typeof body.challenge).toBe('string')
      const anonymous = browserOf({ 'wica.test': fetch })
      const refused = await anonymous.fetch(
        new Request(`${WICA}/auth/methods/accounts/passkey/generate-register-options`),
      )
      expect(refused.status).toBe(401)
    })
  })
}
