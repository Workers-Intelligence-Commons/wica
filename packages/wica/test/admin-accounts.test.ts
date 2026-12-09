// The instance's admins list its accounts, and set a forgotten password when the instance sends no
// email, which signs the account out everywhere.

import { issueSetupToken } from '../src/orgs/port.ts'
import { expect, test } from 'bun:test'
import { accountsSignIn } from '../src/auth/adapters/accounts/method.ts'
import { sqliteAccountsDatabase } from '../src/auth/adapters/sqlite/accounts.ts'
import type { SignUpMode } from '../src/auth/port.ts'
import { hashToken } from '../src/auth/tokens.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { createWica } from '../src/wica.ts'
import { browserOf, WICA } from './auth/harness.ts'
import { databases } from './storage.ts'

const secret = 'a-test-secret-of-at-least-thirty-two-characters'

const post = (path: string, body: unknown) =>
  new Request(`${WICA}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

async function setUp(email: boolean, signUpMode: SignUpMode = 'open') {
  const { db } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const method = accountsSignIn({
    database: sqliteAccountsDatabase(db),
    secret,
    wicaUrl: WICA,
    ...(email ? { email: { send: async () => ({ ok: true, value: undefined }) } } : {}),
  })
  // Anyone creates an account here unless the test says otherwise, so that the tests sign up
  // several people (ADR 0036).
  if (signUpMode === 'open') await ports.auth.signUp.setMode('open', new Date())
  const app = createWica({
    ports,
    auth: { mode: { kind: 'sign-in', methods: [method] } },
    now: () => new Date(),
  })
  /** A browser that signs `who` up with `password`, and the id Wica gave them. */
  async function signUp(who: string, password = `${who}-long-password`) {
    const browser = browserOf({ 'wica.test': (request) => app.fetch(request) })
    const answer = await browser.fetch(
      post('/auth/methods/accounts/sign-up/email', {
        email: `${who}@example.com`,
        password,
        name: who,
      }),
    )
    const session = await browser.fetch(new Request(`${WICA}/auth/session`))
    const { principal } = (await session.json()) as { principal?: { personId: string } }
    return { browser, id: principal?.personId ?? '', status: answer.status }
  }
  return { app, ports, signUp }
}

test('an admin lists the accounts and sets a password, which signs the account out', async () => {
  const { ports, signUp } = await setUp(false)
  const ada = await signUp('ada')
  const bob = await signUp('bob')
  await ports.orgs.setInstanceAdmin(ada.id, true)

  const listed = await ada.browser.fetch(new Request(`${WICA}/api/admin/accounts`))
  expect(listed.status).toBe(200)
  const { accounts } = (await listed.json()) as { accounts: Record<string, unknown>[] }
  expect(accounts).toEqual([
    expect.objectContaining({
      id: ada.id,
      name: 'ada',
      administrator: true,
      signIn: ['accounts'],
      passwordReset: true,
    }),
    expect.objectContaining({ id: bob.id, name: 'bob', administrator: false }),
  ])
  expect((await bob.browser.fetch(new Request(`${WICA}/api/admin/accounts`))).status).toBe(403)

  const set = (password: string) =>
    ada.browser.fetch(post(`/api/admin/accounts/${bob.id}/password`, { password }))
  expect((await set('short')).status).toBe(400)
  expect((await set('a-brand-new-password')).status).toBe(204)
  expect((await bob.browser.fetch(new Request(`${WICA}/auth/session`))).status).toBe(401)

  const signIn = (password: string) =>
    bob.browser.fetch(
      post('/auth/methods/accounts/sign-in/email', { email: 'bob@example.com', password }),
    )
  expect((await signIn('bob-long-password')).status).toBe(401)
  expect((await signIn('a-brand-new-password')).status).toBe(200)
})

test('an instance that sends email lets people reset their password themselves', async () => {
  const { app, ports } = await setUp(true)
  const at = new Date()
  await ports.auth.people.create({ id: 'root', name: 'Root', at })
  await ports.orgs.setInstanceAdmin('root', true)
  await ports.auth.apiKeys.create({
    id: 'k',
    name: 'admin',
    rights: ['wica'],
    createdAt: at,
    personId: 'root',
    tokenHash: await hashToken('wica_key_admin'),
  })
  const response = await app.request('/api/admin/accounts/root/password', {
    method: 'POST',
    headers: { authorization: 'Bearer wica_key_admin', 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'a-brand-new-password' }),
  })
  expect(await response.json()).toMatchObject({ error: 'NotOffered' })
})

test('the last administrator of this Wica is not removed, so someone can still administer it', async () => {
  const { ports, signUp } = await setUp(false)
  const ada = await signUp('ada')
  const bob = await signUp('bob')
  await ports.orgs.setInstanceAdmin(ada.id, true)
  const remove = (who: string) =>
    ada.browser.fetch(new Request(`${WICA}/api/admin/instance/admins/${who}`, { method: 'DELETE' }))
  const alone = await remove(ada.id)
  expect([alone.status, ((await alone.json()) as { error: string }).error]).toEqual([
    409,
    'LastAdministrator',
  ])
  expect((await ada.browser.fetch(new Request(`${WICA}/api/admin/accounts`))).status).toBe(200)
  // With Bob as another administrator, Ada may step down.
  const named = await ada.browser.fetch(
    new Request(`${WICA}/api/admin/instance/admins/${bob.id}`, { method: 'PUT' }),
  )
  expect(named.status).toBe(204)
  expect((await remove(ada.id)).status).toBe(204)
  expect((await ada.browser.fetch(new Request(`${WICA}/api/admin/accounts`))).status).toBe(403)
})

test('the administrator of a fresh Wica invites people, or opens the sign-up to anyone', async () => {
  const { ports, signUp } = await setUp(false, 'invitation')
  // A fresh instance lets its first person in, who becomes its administrator with the setup token
  // the server printed (ADR 0040).
  const issued = await issueSetupToken(ports.orgs, new Date())
  const token = issued.ok ? issued.value : null
  if (token === null) throw new Error('no setup token')
  const ada = await signUp('ada')
  const rule = () => ada.browser.fetch(new Request(`${WICA}/api/admin/sign-up`))
  expect((await rule()).status).toBe(403)
  const setup = (given: string) => ada.browser.fetch(post('/api/admin/setup', { token: given }))
  expect(await (await setup('wica-setup-wrong')).json()).toMatchObject({
    error: 'InvalidSetupToken',
  })
  expect((await setup(token)).status).toBe(204)
  expect((await setup(token)).status).toBe(403)
  expect(await (await rule()).json()).toEqual({ mode: 'invitation', invitations: [] })

  expect((await signUp('bob')).status).toBe(403)
  const invite = (email: string) =>
    ada.browser.fetch(post('/api/admin/sign-up/invitations', { email }))
  expect((await invite('not an address')).status).toBe(400)
  expect((await invite('Bob@Example.com')).status).toBe(204)
  expect(await (await rule()).json()).toMatchObject({
    invitations: [{ email: 'bob@example.com', invitedBy: ada.id }],
  })
  const bob = await signUp('bob')
  expect(bob.status).toBe(200)
  // The invitation served once, and Bob does not administer this Wica.
  expect(await (await rule()).json()).toMatchObject({ invitations: [] })
  expect((await bob.browser.fetch(new Request(`${WICA}/api/admin/sign-up`))).status).toBe(403)

  expect((await invite('carol@example.com')).status).toBe(204)
  const withdrawn = await ada.browser.fetch(
    new Request(`${WICA}/api/admin/sign-up/invitations/carol%40example.com`, { method: 'DELETE' }),
  )
  expect(withdrawn.status).toBe(204)
  expect((await signUp('carol')).status).toBe(403)

  const setMode = (mode: string) =>
    ada.browser.fetch(
      new Request(`${WICA}/api/admin/sign-up`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode }),
      }),
    )
  expect((await setMode('anyone')).status).toBe(400)
  expect((await setMode('open')).status).toBe(204)
  expect((await signUp('carol')).status).toBe(200)
})
