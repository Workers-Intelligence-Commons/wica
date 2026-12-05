import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresOrgStore } from './adapters/postgres/store.ts'
import { sqliteOrgStore } from './adapters/sqlite/store.ts'
import type { OrgStore } from './port.ts'

type OpenStore = () => Promise<{ store: OrgStore; close: () => Promise<void> }>

const createdAt = new Date('2026-12-05T10:00:00.123Z')
const acme = { id: 'acme', name: 'Acme', createdAt }

/** Runs the behavior `OrgStore` promises against every adapter of the port. */
export function orgStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresOrgStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteOrgStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`OrgStore on ${name}`, () => {
      test('returns an organization as created, and refuses a second one with the same id', async () => {
        const { store, close } = await open()
        expect(await store.organization('acme')).toEqual({ ok: true, value: null })
        expect(await store.createOrganization(acme)).toEqual({ ok: true, value: acme })
        expect(await store.organization('acme')).toEqual({ ok: true, value: acme })
        const again = await store.createOrganization({ ...acme, name: 'Other' })
        expect(again).toEqual({
          ok: false,
          failure: { _tag: 'OrganizationExists', organizationId: 'acme' },
        })
        expect(await store.organization('acme')).toEqual({ ok: true, value: acme })
        await close()
      })

      test('adds members, changes a role and removes a member', async () => {
        const { store, close } = await open()
        await store.createOrganization(acme)
        expect(await store.setMember('acme', { personId: 'bob', role: 'member' })).toEqual({
          ok: true,
          value: undefined,
        })
        await store.setMember('acme', { personId: 'ada', role: 'member' })
        await store.setMember('acme', { personId: 'ada', role: 'admin' })
        expect(await store.members('acme')).toEqual({
          ok: true,
          value: [
            { personId: 'ada', role: 'admin' },
            { personId: 'bob', role: 'member' },
          ],
        })
        await store.removeMember('acme', 'bob')
        await store.removeMember('acme', 'nobody')
        expect(await store.members('acme')).toEqual({
          ok: true,
          value: [{ personId: 'ada', role: 'admin' }],
        })
        await close()
      })

      test('refuses members of an organization that does not exist', async () => {
        const { store, close } = await open()
        const unknown = {
          ok: false,
          failure: { _tag: 'UnknownOrganization', organizationId: 'x' },
        } as const
        expect(await store.setMember('x', { personId: 'ada', role: 'admin' })).toEqual(unknown)
        expect(await store.members('x')).toEqual(unknown)
        await close()
      })

      test('gives a viewer their roles and whether they run the instance', async () => {
        const { store, close } = await open()
        expect(await store.viewer('ada')).toEqual({
          ok: true,
          value: { personId: 'ada', instanceAdmin: false, organizations: new Map() },
        })
        await store.createOrganization(acme)
        await store.createOrganization({ id: 'beta', name: 'Beta', createdAt })
        await store.setMember('acme', { personId: 'ada', role: 'admin' })
        await store.setMember('beta', { personId: 'ada', role: 'member' })
        await store.setMember('beta', { personId: 'bob', role: 'admin' })
        await store.setInstanceAdmin('ada', true)
        await store.setInstanceAdmin('ada', true)
        expect(await store.viewer('ada')).toEqual({
          ok: true,
          value: {
            personId: 'ada',
            instanceAdmin: true,
            organizations: new Map([
              ['acme', 'admin'],
              ['beta', 'member'],
            ]),
          },
        })
        await store.setInstanceAdmin('ada', false)
        const viewer = await store.viewer('ada')
        expect(viewer.ok && viewer.value.instanceAdmin).toBe(false)
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const result = await store.viewer('ada')
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
