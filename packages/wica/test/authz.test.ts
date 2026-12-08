import { expect, test } from 'bun:test'
import { authorizationConformance } from '../src/authz/conformance.ts'
import { postgresOrgStore } from '../src/orgs/adapters/postgres/store.ts'
import { sqliteOrgStore } from '../src/orgs/adapters/sqlite/store.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { databases } from './storage.ts'

authorizationConformance({
  postgres: async () => {
    const { db, close } = await databases.postgres()
    return { orgs: postgresOrgStore(db), close }
  },
  sqlite: async () => {
    const { db, close } = await databases.sqlite()
    return { orgs: sqliteOrgStore(db), close }
  },
})

test("the setting's first admins administer the instance by the identity that signs them in", async () => {
  const { db, close } = await databases.sqlite()
  const ports = sqlitePorts(db, { firstAdmins: [{ provider: 'github', subject: '42' }] })
  const at = new Date('2026-12-06T10:00:00Z')
  await ports.auth.people.createWithIdentity(
    { id: 'p1', name: 'Ada', at },
    { provider: 'github', subject: '42' },
  )
  await ports.auth.people.createWithIdentity(
    { id: 'p2', name: 'Bob', at },
    { provider: 'oidc', subject: '42' },
  )
  const administers = async (personId: string) =>
    ports.authorization.may(
      { kind: 'person', personId, credential: 'session', rights: ['wica'] },
      'instance.administer',
      { kind: 'instance' },
    )
  expect(await administers('p1')).toEqual({ ok: true, value: true })
  expect(await administers('p2')).toEqual({ ok: true, value: false })
  await close()
})
