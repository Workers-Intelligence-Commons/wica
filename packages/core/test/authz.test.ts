import { GUEST_PROVIDER } from '../src/auth/port.ts'
import { expect, test } from 'bun:test'
import {
  authorizationConformance,
  ruleCascadeConformance,
  ruleStoreConformance,
} from '../src/authz/conformance.ts'
import { accessStore } from '../src/authz/adapters/access.ts'
import { asPerson } from '../src/authz/port.ts'
import { postgresOrgStore } from '../src/orgs/adapters/postgres/store.ts'
import { sqliteOrgStore } from '../src/orgs/adapters/sqlite/store.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { databases, peopled } from './storage.ts'

authorizationConformance({
  postgres: async () => {
    const { db, close } = await peopled.postgres()
    return { orgs: postgresOrgStore(db), access: accessStore(db), close }
  },
  sqlite: async () => {
    const { db, close } = await peopled.sqlite()
    return { orgs: sqliteOrgStore(db), access: accessStore(db), close }
  },
})

ruleCascadeConformance()
ruleStoreConformance(databases)

test("a guest's daily messages come from the setting, and a person has no such limit", async () => {
  const { db, close } = await peopled.sqlite()
  const { auth, authorization } = sqlitePorts(db, { guestDailyMessages: () => 5 })
  await auth.people.createWithIdentity(
    { id: 'g1', name: 'Guest', at: new Date(0) },
    { provider: GUEST_PROVIDER, subject: 'key' },
  )
  expect(await authorization.limits(asPerson('g1'))).toMatchObject({ value: { dailyMessages: 5 } })
  expect(await authorization.limits(asPerson('ada'))).toMatchObject({
    value: { dailyMessages: null },
  })
  await close()
})
