// How a server names the first administrator of this Wica, and how its operator recovers access
// (ADR 0040) or removes a setting that keeps everyone out (ADR 0080).

import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import {
  announceSetupToken,
  giveSignInLink,
  grantAdministrator,
  removeSetting,
} from '../src/platform/administrators.ts'
import { createSecrets, environmentMasterKey } from '../src/platform/secrets.ts'
import { createInstanceSettings } from '../src/settings/settings.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { blindWith } from '../src/auth/blind.ts'
import { scryptPasswords } from '../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../src/auth/adapters/wica/sign-in.ts'
import { enterBySso, fakeSso, throughSso } from './auth/fake-sso.ts'
import { browserOf, testWica, WICA } from './auth/harness.ts'
import { databases } from './storage.ts'

test('a server prints a setup token while nobody administers it, and none after', async () => {
  const { db } = await databases.sqlite()
  const { auth, orgs } = sqlitePorts(db)
  const lines: string[] = []
  await announceSetupToken(orgs, new Date(), (line) => lines.push(line))
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatch(/give this code when Wica asks for it: wica-setup-\S+$/)
  await auth.people.create({ id: 'ada', name: 'Ada', at: new Date() })
  await orgs.setInstanceAdmin('ada', true)
  await announceSetupToken(orgs, new Date(), (line) => lines.push(line))
  expect(lines).toHaveLength(1)
})

test('the recovery command names an account by its confirmed address or its id', async () => {
  const { db } = await databases.sqlite()
  const { auth, orgs } = sqlitePorts(db)
  const stores = { people: auth.people, passwords: auth.passwords, orgs }
  const at = new Date()
  await auth.people.create({ id: 'ada', name: 'Ada', email: 'ada@example.org', at })
  await auth.people.create({ id: 'bob', name: 'Bob', at })

  expect(await grantAdministrator(stores, 'nobody@example.org')).toMatchObject({ ok: false })
  expect(await grantAdministrator(stores, 'nobody')).toMatchObject({ ok: false })
  expect(await orgs.instanceAdmins()).toEqual({ ok: true, value: [] })
  expect(await grantAdministrator(stores, ' Ada@Example.org ')).toMatchObject({ ok: true })
  expect(await grantAdministrator(stores, 'bob')).toMatchObject({ ok: true })
  const admins = await orgs.instanceAdmins()
  expect(admins.ok && [...admins.value].toSorted()).toEqual(['ada', 'bob'])
})

test('the recovery command takes an address nobody confirmed while one account signs in with it', async () => {
  const { db } = await databases.sqlite()
  const { auth, orgs } = sqlitePorts(db)
  const stores = { people: auth.people, passwords: auth.passwords, orgs }
  const at = new Date()
  const add = async (id: string, name: string) => {
    await auth.people.create({ id, name, at })
    await auth.passwords.set({ personId: id, address: 'ada@example.org', hash: 'x' }, at)
  }
  await add('ada', 'Ada')
  expect(await grantAdministrator(stores, 'Ada@example.org')).toMatchObject({ ok: true })
  expect(await orgs.instanceAdmins()).toEqual({ ok: true, value: ['ada'] })
  // Someone else typed the same address: the command chooses nobody, and says who they are.
  await add('eve', 'Eve')
  const unsure = await grantAdministrator(stores, 'ada@example.org')
  expect(unsure.ok).toBe(false)
  for (const known of ['ada, Ada', 'eve, Eve']) expect(unsure.line).toContain(known)
  expect(await orgs.instanceAdmins()).toEqual({ ok: true, value: ['ada'] })
})

test('a command on the server lets in an account that has neither password nor passkey nor email', async () => {
  let at = new Date('2026-12-20T10:00:00Z')
  const t = await testWica(
    (stores) =>
      wicaSignIn({
        stores,
        now: () => at,
        interfaceAddress: WICA,
        email: () => null,
        passwords: scryptPasswords,
        blind: blindWith('test'),
      }),
    () => at,
  )
  const stores = { ...t.stores, orgs: t.orgs }
  await t.stores.people.create({ id: 'ada', name: 'Ada', at })
  await t.orgs.setInstanceAdmin('ada', true)
  // Nobody knows her id by heart, so an address that is unknown leads to it.
  expect((await giveSignInLink(stores, 'ada@example.org', t.signIn!)).line).toContain('- ada, Ada')
  // An SSO that cut her before does not keep out whom the holder of the server names.
  await t.stores.people.setDeactivated('ada', { at, by: 'sso' })
  const link = async () => {
    const said = await giveSignInLink(stores, 'ada', t.signIn!)
    expect(said.ok).toBe(true)
    return new URL(said.line.split('\n').at(-1) ?? '').hash.slice(1)
  }
  const enter = async (token: string) => {
    const browser = browserOf({ 'wica.test': t.fetch })
    await browser.fetch(
      new Request(`${WICA}/auth/wica/link/enter`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      }),
    )
    return t.wica.personOf(browser)
  }
  const token = await link()
  expect(await enter(token)).toBe('ada')
  expect(await enter(token)).toBeNull()
  const late = await link()
  at = new Date(at.getTime() + 30 * 60_000)
  expect(await enter(late)).toBeNull()
})

test('with an SSO, the command gives a link that ties an account, and none to whom the SSO knows', async () => {
  const sso = await fakeSso(() => new Date())
  const t = await testWica(throughSso(sso, WICA))
  const stores = { ...t.stores, orgs: t.orgs }
  await t.stores.people.create({ id: 'boss', name: 'Boss', at: new Date('2026-12-01T10:00:00Z') })
  const said = await giveSignInLink(stores, 'boss', t.signIn!)
  expect(said).toMatchObject({ ok: true })
  const token = new URL(said.line.split('\n').at(-1) ?? '').hash.slice(1)
  const browser = browserOf({ 'wica.test': t.fetch, 'sso.test': sso })
  const answer = await browser.fetch(
    new Request(`${WICA}/auth/sso/link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }),
  )
  const { to } = (await answer.json()) as { to: string }
  await enterBySso(browser, WICA, 'ada', to)
  expect(await t.wica.personOf(browser)).toBe('boss')
  const again = await giveSignInLink(stores, 'boss', t.signIn!)
  expect(again.ok).toBe(false)
  for (const words of ['SSO', 'WICA_SIGN_IN to wica']) expect(again.line).toContain(words)
})

const now = () => new Date()
const EMAIL = {
  from: 'wica@example.org',
  smtp: { host: 'smtp.example.org', port: 587, security: 'starttls', user: 'wica', password: 'x' },
} as const

/** The settings of a Wica over one database, whose master key may have been lost since. */
async function settingsOf(db: Awaited<ReturnType<typeof databases.sqlite>>['db'], key: string) {
  const ports = sqlitePorts(db)
  const masterKey = environmentMasterKey({ current: btoa(key.repeat(32)) })
  const secrets = createSecrets({ store: ports.secrets, masterKey, now })
  const settings = createInstanceSettings({ store: ports.settings, secrets, now })
  await settings.refresh()
  return settings
}

test('a command on the server removes a setting nobody can reach, even with its master key lost', async () => {
  const { db } = await databases.sqlite()
  const before = await settingsOf(db, 'k')
  expect((await before.change('email', () => EMAIL)).ok).toBe(true)
  expect((await before.change('limits', (it) => ({ ...it, dailyWakes: 7 }))).ok).toBe(true)

  const settings = await settingsOf(db, 'z')
  expect(await removeSetting(settings, 'files')).toMatchObject({ ok: false })
  expect((await removeSetting(settings, 'mail')).line).toContain('email')
  expect(await removeSetting(settings, 'email')).toMatchObject({ ok: true })
  const after = await settingsOf(db, 'z')
  expect(after.current()).toMatchObject({ email: null, limits: { dailyWakes: 7 } })
  // Its password is gone as well.
  expect(db.all(sql`SELECT name FROM secrets`)).toEqual([])
})

test('the command written for Cloudflare removes a setting with its secrets, and nothing else', async () => {
  const written = await Bun.file(
    new URL('../../../packaging/cloudflare/wrangler.jsonc', import.meta.url),
  ).text()
  const command = /--command "(DELETE [^"]+)"/u.exec(written)?.[1]
  const { db } = await databases.sqlite()
  const settings = await settingsOf(db, 'k')
  await settings.change('email', () => EMAIL)
  await settings.change('search', () => ({
    baseUrl: 'https://search.example.org/v1',
    model: 'm',
    apiKey: 'y',
  }))
  for (const statement of command!.split(';')) db.run(sql.raw(statement))
  const after = await settingsOf(db, 'k')
  expect(after.current()).toMatchObject({ email: null, search: { apiKey: 'y' } })
  expect(db.all(sql`SELECT name FROM secrets`)).toHaveLength(1)
})
