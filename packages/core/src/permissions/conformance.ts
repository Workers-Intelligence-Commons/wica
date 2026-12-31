import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { permissionStore } from './adapters/store.ts'
import type { Permission, PermissionLevel, PermissionStore, PermissionTarget } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

const PERSON = { kind: 'person', personId: 'ada' } as const
const AGENT = { kind: 'agent', agentId: 'a1' } as const
const KEY = { kind: 'program', personId: 'ada', program: { kind: 'key', id: 'k1' } } as const
const CLIENT = { kind: 'program', personId: 'ada', program: { kind: 'client', id: 'c9' } } as const
const LEVELS: readonly PermissionLevel[] = [
  { kind: 'instance' },
  { kind: 'organization', organizationId: 'acme' },
  PERSON,
  AGENT,
  KEY,
  CLIENT,
]
const TARGETS: readonly PermissionTarget[] = [
  {},
  { action: 'send' },
  { machineId: 'm1' },
  { machineId: 'm1', action: 'send' },
  // One Wica reaches at an address.
  { machineId: 'e1' },
  { machineId: 'e1', action: 'send' },
]

const levels = (kept: readonly Permission[]) => kept.map(({ level }) => level.kind).toSorted()

/** Runs the behavior `PermissionStore` promises against every adapter of the port, D1 included. */
export function permissionStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, {
    keys: { k1: 'ada', k2: 'bob' },
    clients: ['c9'],
    machines: { m1: 'ada' },
    endpoints: { e1: 'ada' },
  })
  type Opened = { store: PermissionStore; close: () => Promise<void> }
  const adapters: Record<string, () => Promise<Opened>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: permissionStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: permissionStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: permissionStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`PermissionStore: ${name}`, () => {
      test('keeps one answer for each target of each level, apart from the others', async () => {
        const { store, close } = await open()
        for (const level of LEVELS)
          for (const on of TARGETS) {
            value(await store.set(level, on, 'ask'))
            value(await store.set(level, on, 'no'))
          }
        value(await store.set(AGENT, { action: 'send' }, 'yolo'))
        value(await store.set(PERSON, {}, null))
        for (const level of LEVELS) {
          const kept = value(await store.at(level))
          expect(kept.map(({ level: of }) => of)).toEqual(kept.map(() => level))
          expect(kept.map(({ on, answer }) => [JSON.stringify(on), answer]).toSorted()).toEqual(
            TARGETS.filter((on) => level !== PERSON || Object.keys(on).length > 0)
              .map((on) => [
                JSON.stringify(on),
                level === AGENT && JSON.stringify(on) === '{"action":"send"}' ? 'yolo' : 'no',
              ])
              .toSorted(),
          )
        }
        await close()
      })

      test('gives a caller the answers of its own levels and no other', async () => {
        const { store, close } = await open()
        for (const level of [
          ...LEVELS,
          { kind: 'organization', organizationId: 'beta' },
          { kind: 'person', personId: 'bob' },
          { kind: 'agent', agentId: 'a2' },
          { kind: 'program', personId: 'bob', program: { kind: 'key', id: 'k2' } },
        ] satisfies PermissionLevel[])
          value(await store.set(level, {}, 'ask'))
        const base = { personId: 'ada', organizationId: null }
        expect(levels(value(await store.reaching(base)))).toEqual(['instance', 'person'])
        expect(
          levels(value(await store.reaching({ ...base, organizationId: 'acme', agentId: 'a1' }))),
        ).toEqual(['agent', 'instance', 'organization', 'person'])
        const byKey = value(await store.reaching({ ...base, program: KEY.program }))
        expect(levels(byKey)).toEqual(['instance', 'person', 'program'])
        expect(byKey.find(({ level }) => level.kind === 'program')?.level).toEqual(KEY)
        // What the person set anywhere, for their export: every room of the suite is theirs.
        expect(levels(value(await store.ofPerson('ada')))).toEqual([
          'agent',
          'agent',
          'person',
          'program',
          'program',
        ])
        await close()
      })

      test('refuses what does not exist, and forgets one level alone', async () => {
        const { store, close } = await open()
        for (const [level, on] of [
          [{ kind: 'person', personId: 'nobody' }, {}],
          [{ kind: 'agent', agentId: 'nothing' }, {}],
          [PERSON, { connectorId: 'nothing' }],
          [PERSON, { machineId: 'nothing' }],
        ] as const) {
          const set = await store.set(level, on, 'yolo')
          expect(set.ok ? 'kept' : set.failure._tag).toBe('NotFound')
        }
        value(await store.set(PERSON, {}, 'ask'))
        value(await store.set(KEY, {}, 'yolo'))
        value(await store.set(CLIENT, {}, 'yolo'))
        value(await store.forget(KEY))
        expect(value(await store.at(KEY))).toEqual([])
        expect(value(await store.at(CLIENT))).toHaveLength(1)
        expect(value(await store.at(PERSON))).toHaveLength(1)
        await close()
      })

      test('remembers whom it told what YOLO means', async () => {
        const { store, close } = await open()
        expect(value(await store.warned('ada'))).toBe(false)
        for (const at of [1, 2]) value(await store.warn('ada', new Date(at)))
        expect(value(await store.warned('ada'))).toBe(true)
        expect(value(await store.warned('bob'))).toBe(false)
        await close()
      })

      test('fails with StorageUnavailable when the storage is gone', async () => {
        const { store, close } = await open()
        await close()
        for (const done of [
          await store.at(PERSON),
          await store.reaching({ personId: 'ada', organizationId: null }),
          await store.set(PERSON, {}, 'no'),
          await store.forget(PERSON),
          await store.warned('ada'),
        ])
          expect(done.ok ? 'done' : done.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
