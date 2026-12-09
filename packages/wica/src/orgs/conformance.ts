import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresOrgStore } from './adapters/postgres/store.ts'
import { sqliteOrgStore } from './adapters/sqlite/store.ts'
import { issueSetupToken, type OrgStore, setupTokenHash } from './port.ts'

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
    d1: async () => {
      const { db, close } = await databases.d1()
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

      test('keeps an owner: the last one is neither demoted nor removed, even by changes at once', async () => {
        const { store, close } = await open()
        await store.createOrganization(acme)
        await store.setMember('acme', { personId: 'ada', role: 'owner' })
        const last = { ok: false, failure: { _tag: 'LastOwner', organizationId: 'acme' } } as const
        expect(await store.setMember('acme', { personId: 'ada', role: 'admin' })).toEqual(last)
        expect(await store.removeMember('acme', 'ada')).toEqual(last)
        await store.setMember('acme', { personId: 'bob', role: 'owner' })
        // Two owners step down at once: one of them stays.
        const both = await Promise.all([
          store.setMember('acme', { personId: 'ada', role: 'member' }),
          store.removeMember('acme', 'bob'),
        ])
        expect(both.filter((r) => r.ok)).toHaveLength(1)
        expect(both.filter((r) => !r.ok)).toEqual([last])
        const members = await store.members('acme')
        expect(members.ok && members.value.filter((m) => m.role === 'owner')).toHaveLength(1)
        // A member who is not an owner comes and goes freely.
        expect(await store.setMember('acme', { personId: 'cy', role: 'member' })).toEqual({
          ok: true,
          value: undefined,
        })
        expect(await store.removeMember('acme', 'cy')).toEqual({ ok: true, value: undefined })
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
        await store.setInstanceAdmin('bob', true)
        await store.setInstanceAdmin('ada', false)
        const viewer = await store.viewer('ada')
        expect(viewer.ok && viewer.value.instanceAdmin).toBe(false)
        await close()
      })

      test('keeps one administrator at least, even when two leave at once', async () => {
        const { store, close } = await open()
        await store.setInstanceAdmin('ada', true)
        expect(await store.setInstanceAdmin('ada', false)).toEqual({
          ok: false,
          failure: { _tag: 'LastAdministrator' },
        })
        await store.setInstanceAdmin('bob', true)
        const both = await Promise.all([
          store.setInstanceAdmin('ada', false),
          store.setInstanceAdmin('bob', false),
        ])
        expect(both.filter((result) => result.ok)).toHaveLength(1)
        expect(await store.instanceAdmins()).toMatchObject({
          ok: true,
          value: [expect.any(String)],
        })
        // Removing someone who is not an administrator changes nothing and succeeds.
        expect((await store.setInstanceAdmin('zed', false)).ok).toBe(true)
        // Erasing an account forgets its administration whatever the rule, for the erasure alone.
        const remaining = await store.instanceAdmins()
        const left = remaining.ok ? (remaining.value[0] ?? '') : ''
        expect((await store.forgetInstanceAdmin(left)).ok).toBe(true)
        expect(await store.instanceAdmins()).toEqual({ ok: true, value: [] })
        await close()
      })

      test('a setup token makes one person administrator, once, and only while none exists', async () => {
        const { store, close } = await open()
        // The store receives only the token's hash.
        const kept: string[] = []
        const issuing = {
          issueSetupToken: (hash: string, at: Date) => {
            kept.push(hash)
            return store.issueSetupToken(hash, at)
          },
        }
        const first = await issueSetupToken(issuing, createdAt)
        if (!first.ok || first.value === null) throw new Error('no setup token was issued')
        const token = first.value
        expect(kept).toEqual([await setupTokenHash(token)])
        expect(kept[0]).not.toContain(token)
        // A new token replaces the one before it.
        const second = await issueSetupToken(store, createdAt)
        if (!second.ok || second.value === null) throw new Error('no second token was issued')
        expect(await store.useSetupToken(await setupTokenHash(token), 'eve', createdAt)).toEqual({
          ok: true,
          value: false,
        })
        // The token itself, not its hash, opens nothing.
        expect(await store.useSetupToken(second.value, 'eve', createdAt)).toEqual({
          ok: true,
          value: false,
        })
        // Two people who send the token at the same time: one of them becomes administrator.
        const hash = await setupTokenHash(second.value)
        const used = await Promise.all([
          store.useSetupToken(hash, 'ada', createdAt),
          store.useSetupToken(hash, 'bob', createdAt),
        ])
        expect(used.filter((result) => result.ok && result.value)).toHaveLength(1)
        const admins = await store.instanceAdmins()
        expect(admins.ok && admins.value.length).toBe(1)
        expect(await store.useSetupToken(hash, 'zed', createdAt)).toEqual({
          ok: true,
          value: false,
        })
        // Once the instance has an administrator, no token is issued any more.
        expect(await issueSetupToken(store, createdAt)).toEqual({ ok: true, value: null })
        await close()
      })

      test('stores each of the four roles, and lists organizations and admins', async () => {
        const { store, close } = await open()
        await store.createOrganization({ id: 'beta', name: 'Beta', createdAt })
        await store.createOrganization(acme)
        for (const [personId, role] of [
          ['ada', 'owner'],
          ['bob', 'admin'],
          ['cy', 'member'],
          ['dee', 'viewer'],
        ] as const)
          await store.setMember('acme', { personId, role })
        expect(await store.members('acme')).toEqual({
          ok: true,
          value: [
            { personId: 'ada', role: 'owner' },
            { personId: 'bob', role: 'admin' },
            { personId: 'cy', role: 'member' },
            { personId: 'dee', role: 'viewer' },
          ],
        })
        expect(await store.organizations()).toEqual({
          ok: true,
          value: [acme, { id: 'beta', name: 'Beta', createdAt }],
        })
        await store.setInstanceAdmin('zed', true)
        await store.setInstanceAdmin('ada', true)
        expect(await store.instanceAdmins()).toEqual({ ok: true, value: ['ada', 'zed'] })
        await close()
      })

      test("keeps the directory's groups and their members", async () => {
        const { store, close } = await open()
        expect(await store.group('g1')).toEqual({ ok: true, value: null })
        const engineers = { id: 'g1', name: 'Engineers', members: ['bob', 'ada', 'bob'] }
        expect(await store.putGroup(engineers)).toEqual({
          ok: true,
          value: { id: 'g1', name: 'Engineers', members: ['ada', 'bob'] },
        })
        await store.putGroup({ id: 'g2', name: 'Admins', members: ['ada'] })
        expect(await store.groupsOf('ada')).toEqual({
          ok: true,
          value: [
            { id: 'g1', name: 'Engineers', members: ['ada', 'bob'] },
            { id: 'g2', name: 'Admins', members: ['ada'] },
          ],
        })
        // Replacing a group replaces its name and its members.
        await store.putGroup({ id: 'g1', name: 'Engineering', members: ['cy', 'bob'] })
        expect(await store.group('g1')).toEqual({
          ok: true,
          value: { id: 'g1', name: 'Engineering', members: ['bob', 'cy'] },
        })
        expect(await store.changeGroupMembers('g1', ['dee', 'cy'], ['bob', 'nobody'])).toEqual({
          ok: true,
          value: { id: 'g1', name: 'Engineering', members: ['cy', 'dee'] },
        })
        expect(await store.changeGroupMembers('missing', ['ada'], [])).toEqual({
          ok: true,
          value: null,
        })
        expect(await store.group('missing')).toEqual({ ok: true, value: null })
        await store.removeGroup('g2')
        await store.removeGroup('g2')
        expect(await store.groups()).toEqual({
          ok: true,
          value: [{ id: 'g1', name: 'Engineering', members: ['cy', 'dee'] }],
        })
        expect(await store.groupsOf('ada')).toEqual({ ok: true, value: [] })
        await close()
      })

      test('keeps groups of more members, and more groups, than a statement of D1 takes parameters', async () => {
        const { store, close } = await open()
        const people = Array.from({ length: 150 }, (_, i) => `p${String(i).padStart(3, '0')}`)
        const big = { id: 'g-big', name: 'Everyone', members: people }
        expect(await store.putGroup(big)).toEqual({ ok: true, value: big })
        const changed = await store.changeGroupMembers('g-big', [], people.slice(0, 120))
        expect(changed).toEqual({ ok: true, value: { ...big, members: people.slice(120) } })
        expect(await store.putGroup({ ...big, members: people.slice(0, 10) })).toEqual({
          ok: true,
          value: { ...big, members: people.slice(0, 10) },
        })
        const ids = Array.from({ length: 120 }, (_, i) => `g${String(i).padStart(3, '0')}`)
        for (const id of ids) await store.putGroup({ id, name: id, members: [people[0] ?? ''] })
        const listed = await store.groups()
        expect(listed.ok && listed.value.length).toBe(121)
        expect(listed.ok && listed.value.every((g) => g.members.length > 0)).toBe(true)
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
