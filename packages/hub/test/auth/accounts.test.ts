import { describe, expect, test } from 'bun:test'
import { type EmailMessage, accountsSignIn } from '../../src/auth/adapters/accounts/method.ts'
import { postgresAccountsDatabase } from '../../src/auth/adapters/postgres/accounts.ts'
import { postgresAuthStores } from '../../src/auth/adapters/postgres/store.ts'
import { sqliteAccountsDatabase } from '../../src/auth/adapters/sqlite/accounts.ts'
import { type SignInDriver, signInMethodConformance } from '../../src/auth/conformance.ts'
import { authentication } from '../../src/auth/routes.ts'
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
    test('sign a person in with the link sent by email, and confirm addresses', async () => {
      const sent: EmailMessage[] = []
      const method = accountsSignIn({
        database: await accountsDatabase(),
        secret,
        hubUrl: HUB,
        sendEmail: async (message) => {
          sent.push(message)
        },
      })
      const { hub, fetch } = await testHub([method])
      const browser = browserOf({ 'hub.test': fetch })
      const asked = await browser.fetch(
        json('/sign-in/magic-link', { email: email('ada'), callbackURL: '/' }),
      )
      expect(asked.status).toBe(200)
      expect(sent.map((m) => m.to)).toEqual([email('ada')])
      const link = sent[0]?.text.match(/https?:\/\/\S+/)?.[0] ?? ''
      await browser.fetch(new Request(link))
      expect(await hub.personOf(browser)).not.toBeNull()

      // With email, a password account signs in only once its address is confirmed.
      const other = browserOf({ 'hub.test': fetch })
      await other.fetch(
        json('/sign-up/email', { email: email('bob'), password: password('bob'), name: 'Bob' }),
      )
      expect(await hub.personOf(other)).toBeNull()
      expect(sent.at(-1)?.subject).toBe('Confirm your email address')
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
