// How a server names the first administrator of this Wica, and how its operator recovers access
// (ADR 0040) or removes a setting that keeps everyone out (ADR 0080).

import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import {
  announceSetupToken,
  grantAdministrator,
  removeSetting,
} from '../src/platform/administrators.ts'
import { createSecrets, environmentMasterKey } from '../src/platform/secrets.ts'
import { createInstanceSettings } from '../src/settings/settings.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { databases } from './storage.ts'

test('a server prints a setup token while nobody administers it, and none after', async () => {
  const { db } = await databases.sqlite()
  const { orgs } = sqlitePorts(db)
  const lines: string[] = []
  await announceSetupToken(orgs, new Date(), (line) => lines.push(line))
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatch(/give this setup token to become one: wica-setup-\S+$/)
  await orgs.setInstanceAdmin('ada', true)
  await announceSetupToken(orgs, new Date(), (line) => lines.push(line))
  expect(lines).toHaveLength(1)
})

test('the recovery command names an account by its confirmed address or its id', async () => {
  const { db } = await databases.sqlite()
  const { auth, orgs } = sqlitePorts(db)
  const stores = { people: auth.people, orgs }
  const at = new Date()
  const github = { provider: 'github', subject: '1' }
  await auth.people.createWithIdentity({ id: 'ada', name: 'Ada', at }, github)
  await auth.people.setEmail(github, 'ada@example.org')
  await auth.people.create({ id: 'bob', name: 'Bob', at })

  expect(await grantAdministrator(stores, 'nobody@example.org')).toMatchObject({ ok: false })
  expect(await grantAdministrator(stores, 'nobody')).toMatchObject({ ok: false })
  expect(await orgs.instanceAdmins()).toEqual({ ok: true, value: [] })
  expect(await grantAdministrator(stores, ' Ada@Example.org ')).toMatchObject({ ok: true })
  expect(await grantAdministrator(stores, 'bob')).toMatchObject({ ok: true })
  const admins = await orgs.instanceAdmins()
  expect(admins.ok && [...admins.value].toSorted()).toEqual(['ada', 'bob'])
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
