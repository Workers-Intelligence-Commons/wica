// How a server names the first administrator of this Wica, and how its operator recovers access
// (ADR 0040).

import { expect, test } from 'bun:test'
import { announceSetupToken, grantAdministrator } from '../src/platform/administrators.ts'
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
