import { expect, test } from 'bun:test'
import { type Directory, ldapSignIn } from '../../src/auth/adapters/ldap/method.ts'
import { type SignInDriver, signInMethodConformance } from '../../src/auth/conformance.ts'
import { browserOf, WICA, testWica } from './harness.ts'

/** A directory of two people, in place of an LDAP server. */
const directory = (available = true): Directory => ({
  async verify(username, password) {
    if (!available) throw new Error('unreachable')
    const people: Record<string, { password: string; name: string }> = {
      ada: { password: 'ada-password', name: 'Ada' },
      bob: { password: 'bob-password', name: 'Bob' },
    }
    const person = people[username]
    return person && person.password === password ? { subject: username, name: person.name } : null
  },
})

const post = (username: string, password: string) =>
  new Request(`${WICA}/auth/methods/ldap/start`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })

signInMethodConformance('ldap', async () => {
  const method = ldapSignIn({ id: 'ldap', label: 'Directory', directory: directory() })
  const { wica, fetch } = await testWica([method])
  const driver: SignInDriver = {
    method,
    signIn: (_wica, browser, who) => browser.fetch(post(who, `${who}-password`)),
    failedSignIn: (_wica, browser) => browser.fetch(post('ada', 'wrong')),
  }
  return { wica, browser: () => browserOf({ 'wica.test': fetch }), driver }
})

test('LDAP sign-in answers 401 to a wrong password, 503 when the directory is down', async () => {
  const up = await testWica([ldapSignIn({ id: 'ldap', label: 'D', directory: directory() })])
  expect((await up.fetch(post('ada', 'wrong'))).status).toBe(401)
  expect((await up.fetch(post('ada', ''))).status).toBe(401)
  const down = await testWica([ldapSignIn({ id: 'ldap', label: 'D', directory: directory(false) })])
  expect((await down.fetch(post('ada', 'ada-password'))).status).toBe(503)
})

test("LDAP sign-in takes no body another site's form could send", async () => {
  const up = await testWica([ldapSignIn({ id: 'ldap', label: 'D', directory: directory() })])
  const form = new Request(`${WICA}/auth/methods/ldap/start`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ username: 'ada', password: 'ada-password' }),
  })
  const answer = await up.fetch(form)
  expect(answer.status).toBe(415)
  expect(answer.headers.get('set-cookie')).toBeNull()
})
