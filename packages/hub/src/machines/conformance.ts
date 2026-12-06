import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresMachineStore } from './adapters/postgres/store.ts'
import { sqliteMachineStore } from './adapters/sqlite/store.ts'
import type { BackgroundCall, MachineDescription, MachineStore, Pairing } from './port.ts'

type OpenStore = () => Promise<{ store: MachineStore; close: () => Promise<void> }>

const description: MachineDescription = {
  os: 'linux',
  arch: 'x64',
  release: '6.1.0',
  hostname: 'laptop',
  programs: ['git', 'bun'],
}

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 5, 10, minutes))

const pairing = (overrides: Partial<Pairing> = {}): Pairing => ({
  id: 'pairing-1',
  code: 'K7QF-3MZD',
  secretHash: 'hash',
  name: 'laptop',
  suite: 'suite-a',
  publicKey: 'key-1',
  description,
  callback: 'http://127.0.0.1:4100/wica-pairing/x',
  createdAt: at(0),
  expiresAt: at(10),
  machineId: null,
  ...overrides,
})

const tag = (result: { ok: boolean; failure?: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure?._tag

/** Runs the behavior `MachineStore` promises against every adapter of the port. */
export function machineStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresMachineStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteMachineStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`MachineStore on ${name}`, () => {
      test('approving a pending pairing creates its machine with the pairing key', async () => {
        const { store, close } = await open()
        expect(tag(await store.createPairing(pairing()))).toBe('ok')
        expect(await store.pairingByCode('K7QF-3MZD')).toEqual({ ok: true, value: pairing() })
        const approved = await store.approvePairing({
          code: 'K7QF-3MZD',
          owner: 'ada',
          machineId: 'm1',
          now: at(5),
        })
        const machine = {
          id: 'm1',
          owner: 'ada',
          name: 'laptop',
          suite: 'suite-a',
          publicKey: 'key-1',
          description,
          createdAt: at(5),
          lastSeenAt: null,
          bootId: null,
        }
        expect(approved).toEqual({
          ok: true,
          value: { machine, pairing: pairing({ machineId: 'm1' }) },
        })
        expect(await store.machine('m1')).toEqual({ ok: true, value: machine })
        expect(await store.pairing('pairing-1')).toEqual({
          ok: true,
          value: pairing({ machineId: 'm1' }),
        })
        await close()
      })

      test('a pairing is approved once, and never after it expires', async () => {
        const { store, close } = await open()
        await store.createPairing(pairing())
        await store.createPairing(pairing({ id: 'pairing-2', code: 'AAAA-BBBB', expiresAt: at(1) }))
        await store.approvePairing({ code: 'K7QF-3MZD', owner: 'ada', machineId: 'm1', now: at(5) })
        expect(
          tag(
            await store.approvePairing({
              code: 'K7QF-3MZD',
              owner: 'eve',
              machineId: 'm2',
              now: at(6),
            }),
          ),
        ).toBe('PairingClosed')
        expect(
          tag(
            await store.approvePairing({
              code: 'AAAA-BBBB',
              owner: 'ada',
              machineId: 'm3',
              now: at(5),
            }),
          ),
        ).toBe('PairingClosed')
        expect(
          tag(
            await store.approvePairing({
              code: 'NONE-NONE',
              owner: 'ada',
              machineId: 'm4',
              now: at(5),
            }),
          ),
        ).toBe('NotFound')
        expect(await store.machine('m2')).toEqual({ ok: true, value: null })
        expect(await store.machine('m3')).toEqual({ ok: true, value: null })
        await close()
      })

      test('a code held by another pairing is refused', async () => {
        const { store, close } = await open()
        await store.createPairing(pairing())
        expect(
          tag(await store.createPairing(pairing({ id: 'pairing-2', publicKey: 'other' }))),
        ).toBe('CodeTaken')
        await close()
      })

      test('lists and removes only the machines of their owner', async () => {
        const { store, close } = await open()
        for (const [i, owner, machineName] of [
          [1, 'ada', 'server'],
          [2, 'ada', 'laptop'],
          [3, 'bob', 'desktop'],
        ] as const) {
          await store.createPairing(
            pairing({ id: `p${i}`, code: `CODE-000${i}`, name: machineName }),
          )
          await store.approvePairing({
            code: `CODE-000${i}`,
            owner,
            machineId: `m${i}`,
            now: at(5),
          })
        }
        const listed = await store.machines('ada')
        expect(listed.ok ? listed.value.map((m) => m.name) : listed).toEqual(['laptop', 'server'])
        expect(tag(await store.removeMachine('bob', 'm1'))).toBe('NotFound')
        expect(tag(await store.removeMachine('ada', 'm1'))).toBe('ok')
        expect(await store.machine('m1')).toEqual({ ok: true, value: null })
        await close()
      })

      test('rotates a key only while it is still the key the caller read', async () => {
        const { store, close } = await open()
        await store.createPairing(pairing())
        await store.approvePairing({ code: 'K7QF-3MZD', owner: 'ada', machineId: 'm1', now: at(5) })
        const rotated = await store.rotateKey({
          id: 'm1',
          from: 'key-1',
          suite: 'suite-b',
          publicKey: 'key-2',
        })
        expect(rotated.ok ? [rotated.value.suite, rotated.value.publicKey] : rotated).toEqual([
          'suite-b',
          'key-2',
        ])
        expect(
          tag(
            await store.rotateKey({
              id: 'm1',
              from: 'key-1',
              suite: 'suite-c',
              publicKey: 'key-3',
            }),
          ),
        ).toBe('KeyChanged')
        expect(
          tag(
            await store.rotateKey({
              id: 'nope',
              from: 'key-1',
              suite: 'suite-c',
              publicKey: 'key-3',
            }),
          ),
        ).toBe('NotFound')
        const machine = await store.machine('m1')
        expect(machine.ok ? machine.value?.publicKey : machine).toBe('key-2')
        await close()
      })

      test('a new start of the machine forgets the tasks of the earlier start', async () => {
        const { store, close } = await open()
        await store.createPairing(pairing())
        await store.approvePairing({ code: 'K7QF-3MZD', owner: 'ada', machineId: 'm1', now: at(5) })
        expect(
          await store.recordConnection({ id: 'm1', bootId: 'boot-1', description, now: at(6) }),
        ).toEqual({
          ok: true,
          value: { gone: [] },
        })
        const task = {
          machineId: 'm1',
          taskId: 't1',
          conversationId: 'c1',
          bootId: 'boot-1',
          createdAt: at(7),
        }
        await store.recordTask(task)
        expect(await store.tasks('m1')).toEqual({ ok: true, value: [task] })
        // The same start connecting again keeps its tasks.
        expect(
          await store.recordConnection({ id: 'm1', bootId: 'boot-1', description, now: at(8) }),
        ).toEqual({
          ok: true,
          value: { gone: [] },
        })
        expect(
          await store.recordConnection({ id: 'm1', bootId: 'boot-2', description, now: at(9) }),
        ).toEqual({
          ok: true,
          value: { gone: [task] },
        })
        expect(await store.tasks('m1')).toEqual({ ok: true, value: [] })
        const machine = await store.machine('m1')
        expect(machine.ok ? [machine.value?.bootId, machine.value?.lastSeenAt] : machine).toEqual([
          'boot-2',
          at(9),
        ])
        expect(
          tag(await store.recordConnection({ id: 'nope', bootId: 'b', description, now: at(9) })),
        ).toBe('NotFound')
        await close()
      })

      test('holds the Local servers of each person by name', async () => {
        const { store, close } = await open()
        await store.putLocalServer('ada', { name: 'git', command: 'uvx', args: ['mcp-server-git'] })
        await store.putLocalServer('ada', { name: 'fs', command: 'npx', args: ['-y', 'server fs'] })
        await store.putLocalServer('ada', {
          name: 'git',
          command: 'uvx',
          args: ['mcp-server-git', '--v2'],
        })
        await store.putLocalServer('bob', { name: 'other', command: 'x', args: [] })
        expect(await store.localServers('ada')).toEqual({
          ok: true,
          value: [
            { name: 'fs', command: 'npx', args: ['-y', 'server fs'] },
            { name: 'git', command: 'uvx', args: ['mcp-server-git', '--v2'] },
          ],
        })
        expect(tag(await store.removeLocalServer('ada', 'other'))).toBe('NotFound')
        expect(tag(await store.removeLocalServer('ada', 'fs'))).toBe('ok')
        const left = await store.localServers('ada')
        expect(left.ok ? left.value.map((s) => s.name) : left).toEqual(['git'])
        await close()
      })

      test('keeps background calls by deadline until their outcome is delivered', async () => {
        const { store, close } = await open()
        const call = (callId: string, deadline: Date): BackgroundCall => ({
          conversationId: 'c1',
          callId,
          owner: 'ada',
          tool: 'run_command',
          input: { machine: 'laptop', command: 'make', env: { CI: '1' } },
          deadline,
          createdAt: at(1),
          sentAt: null,
        })
        expect(await store.recordBackgroundCall(call('late', at(30)))).toEqual({
          ok: true,
          value: { created: true },
        })
        expect(await store.recordBackgroundCall(call('soon', at(20)))).toEqual({
          ok: true,
          value: { created: true },
        })
        // The same call kept again leaves the first record as it was.
        expect(await store.recordBackgroundCall({ ...call('late', at(40)), tool: 'x' })).toEqual({
          ok: true,
          value: { created: false },
        })
        // Another conversation may use the same call identifier.
        const other = { ...call('soon', at(25)), conversationId: 'c2' }
        await store.recordBackgroundCall(other)
        expect(await store.backgroundCalls()).toEqual({
          ok: true,
          value: [call('soon', at(20)), other, call('late', at(30))],
        })

        expect(tag(await store.markBackgroundCallSent('c1', 'soon', at(2)))).toBe('ok')
        expect(tag(await store.markBackgroundCallSent('c1', 'nope', at(2)))).toBe('NotFound')
        expect(tag(await store.removeBackgroundCall('c1', 'late'))).toBe('ok')
        expect(tag(await store.removeBackgroundCall('c1', 'late'))).toBe('ok')
        expect(await store.backgroundCalls()).toEqual({
          ok: true,
          value: [{ ...call('soon', at(20)), sentAt: at(2) }, other],
        })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        expect(tag(await store.machines('ada'))).toBe('StorageUnavailable')
        expect(tag(await store.createPairing(pairing()))).toBe('StorageUnavailable')
      })
    })
  }
}
