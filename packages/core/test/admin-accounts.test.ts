// The instance's admins list its accounts, and make a link that lets someone in again while the
// instance sends no email.

import { issueSetupToken } from '../src/orgs/port.ts'
import { expect, test } from 'bun:test'
import { blindWith } from '../src/auth/blind.ts'
import { scryptPasswords } from '../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../src/auth/adapters/wica/sign-in.ts'
import type { SignUpMode } from '../src/auth/port.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { createWica } from '../src/wica.ts'
import { browserOf, WICA } from './auth/harness.ts'
import { signedIn } from './fixtures/signed-in.ts'
import { databases } from './storage.ts'

const post = (path: string, body: unknown) =>
  new Request(`${WICA}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const list = () => new Request(`${WICA}/api/admin/accounts`)

async function setUp(email: boolean, signUpMode: SignUpMode = 'open') {
  const { db } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const signIn = wicaSignIn({
    stores: ports.auth,
    now: () => new Date(),
    interfaceAddress: WICA,
    passwords: scryptPasswords,
    blind: blindWith('test'),
    email: () =>
      email
        ? {
            send: async () => ({ ok: true, value: undefined }),
            check: async () => ({ ok: true, value: undefined }),
          }
        : null,
  })
  // Anyone creates an account here unless the test says otherwise, so that the tests sign up
  // several people (ADR 0036).
  if (signUpMode === 'open') await ports.auth.signUp.setMode('open', new Date())
  const app = createWica({
    ports,
    auth: { mode: { kind: 'sign-in', signIn } },
    now: () => new Date(),
  })
  /** A browser that signs `who` up with `password`, and the id Wica gave them. */
  async function signUp(who: string, password = `${who}-long-password`) {
    const browser = browserOf({ 'wica.test': (request) => app.fetch(request) })
    const answer = await browser.fetch(
      post('/auth/wica/password/create', { email: `${who}@example.com`, password, name: who }),
    )
    const session = await browser.fetch(new Request(`${WICA}/auth/session`))
    const { principal } = (await session.json()) as { principal?: { personId: string } }
    return { browser, id: principal?.personId ?? '', status: answer.status }
  }
  return { app, ports, signUp }
}

test('an admin lists the accounts and makes a link that lets one person in, once', async () => {
  const { ports, signUp } = await setUp(false)
  const [ada, bob] = [await signUp('ada'), await signUp('bob')]
  await ports.orgs.setInstanceAdmin(ada.id, true)
  const listed = await ada.browser.fetch(list())
  expect(listed.status).toBe(200)
  const { accounts } = (await listed.json()) as { accounts: Record<string, unknown>[] }
  // An address nobody confirmed is not shown as theirs.
  expect(accounts).toEqual([
    expect.objectContaining({ id: ada.id, name: 'ada', administrator: true, email: null }),
    expect.objectContaining({ id: bob.id, name: 'bob', administrator: false, linkOffered: true }),
  ])
  expect((await bob.browser.fetch(list())).status).toBe(403)

  const make = (browser: typeof ada.browser) =>
    browser.fetch(post(`/api/admin/accounts/${bob.id}/link`, {}))
  expect((await make(bob.browser)).status).toBe(403)
  const made = (await (await make(ada.browser)).json()) as { url: string }
  const token = new URL(made.url).hash.slice(1)
  const enter = () => ada.browser.fetch(post('/auth/wica/link/enter', { token }))
  expect((await enter()).status).toBe(204)
  const session = await ada.browser.fetch(new Request(`${WICA}/auth/session`))
  expect(await session.json()).toMatchObject({ principal: { personId: bob.id } })
  expect((await enter()).status).toBe(404)
})

test('an administrator gives a link even though emails leave, to someone who has no address', async () => {
  const { app, ports } = await setUp(true)
  const at = new Date()
  await ports.auth.people.create({ id: 'root', name: 'Root', at })
  await ports.orgs.setInstanceAdmin('root', true)
  await ports.auth.people.create({ id: 'bob', name: 'Bob', at })
  const response = await app.request('/api/admin/accounts/bob/link', {
    method: 'POST',
    headers: { ...(await signedIn(ports.auth, 'root')), 'content-type': 'application/json' },
    body: '{}',
  })
  expect(response.status).toBe(201)
  const { url } = (await response.json()) as { url: string }
  const opened = await app.request('/auth/wica/link/enter', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: new URL(url).hash.slice(1) }),
  })
  expect(opened.status).toBe(204)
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
  // Not when Bob lost their access: nobody would administer.
  await ports.auth.people.setDeactivated(bob.id, { at: new Date(), by: 'sso' })
  expect((await remove(ada.id)).status).toBe(409)
  await ports.auth.people.setDeactivated(bob.id, null)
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

  expect((await signUp('bob')).id).toBe('')
  const invite = (email: string) =>
    ada.browser.fetch(post('/api/admin/sign-up/invitations', { email }))
  expect((await invite('not an address')).status).toBe(400)
  expect((await invite('Bob@Example.com')).status).toBe(204)
  expect(await (await rule()).json()).toMatchObject({
    invitations: [{ email: 'bob@example.com', invitedBy: ada.id }],
  })
  const bob = await signUp('bob')
  expect(bob.status).toBe(204)
  // The invitation served once, and Bob does not administer this Wica.
  expect(await (await rule()).json()).toMatchObject({ invitations: [] })
  expect((await bob.browser.fetch(new Request(`${WICA}/api/admin/sign-up`))).status).toBe(403)

  expect((await invite('carol@example.com')).status).toBe(204)
  const withdrawn = await ada.browser.fetch(
    new Request(`${WICA}/api/admin/sign-up/invitations/carol%40example.com`, { method: 'DELETE' }),
  )
  expect(withdrawn.status).toBe(204)
  expect((await signUp('carol')).id).toBe('')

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
  expect((await signUp('carol')).status).toBe(204)
})

test('someone the former SSO cut gets their access back from an administrator, with their key', async () => {
  const { ports, signUp } = await setUp(false)
  const [ada, bob] = [await signUp('ada'), await signUp('bob')]
  await ports.orgs.setInstanceAdmin(ada.id, true)
  await ports.auth.people.setDeactivated(bob.id, { at: new Date(), by: 'sso' })
  const reached = async () => (await bob.browser.fetch(new Request(`${WICA}/auth/session`))).status
  const give = (browser: typeof ada.browser, id: string) =>
    browser.fetch(new Request(`${WICA}/api/admin/accounts/${id}/access`, { method: 'PUT' }))
  expect(await reached()).toBe(401)
  expect((await give(bob.browser, bob.id)).status).toBe(401)
  expect(await reached()).toBe(401)
  expect((await give(ada.browser, 'nobody')).status).toBe(404)
  expect((await give(ada.browser, bob.id)).status).toBe(204)
  expect(await reached()).toBe(200)
  expect((await give(bob.browser, bob.id)).status).toBe(403)
})
