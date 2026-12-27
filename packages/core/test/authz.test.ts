import { expect, test } from 'bun:test'
import {
  authorizationConformance,
  ruleCascadeConformance,
  ruleStoreConformance,
} from '../src/authz/conformance.ts'
import { asPerson, guestOwnerId } from '../src/authz/port.ts'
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

ruleCascadeConformance()
ruleStoreConformance(databases)

test("a guest's daily messages come from the setting, and a person has no such limit", async () => {
  const { db, close } = await databases.sqlite()
  const { authorization } = sqlitePorts(db, { guestDailyMessages: () => 5 })
  expect(authorization.limits(asPerson(guestOwnerId('g1'))).dailyMessages).toBe(5)
  expect(authorization.limits(asPerson('ada')).dailyMessages).toBeNull()
  await close()
})
