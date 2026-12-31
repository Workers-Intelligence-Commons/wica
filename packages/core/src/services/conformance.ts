import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresCallStore } from './adapters/postgres/store.ts'
import { sqliteCallStore } from './adapters/sqlite/store.ts'
import type { CallRecord, CallStore } from './port.ts'

type OpenStore = () => Promise<{ store: CallStore; close: () => Promise<void> }>

const t0 = new Date('2026-12-06T10:00:00.123Z')
const t1 = new Date('2026-12-06T10:05:00.456Z')

const call = (callId: string, changes: Partial<CallRecord> = {}): CallRecord => ({
  caller: 'agent:a1',
  callId,
  person: 'ada',
  rights: null,
  askedBy: ['bob'],
  service: 'connect_service',
  input: { service: 'notion', labels: ['home', null] },
  status: 'waiting',
  wait: { for: 'agreement' },
  state: null,
  joint: false,
  reason: null,
  result: null,
  createdAt: t0,
  updatedAt: t0,
  ...changes,
})

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${JSON.stringify(result.failure)}`)
  return result.value
}

/** Runs the behavior `CallStore` promises against every adapter of the port. */
export function callStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, { keys: { p1: 'ada', p2: 'ada' } })
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresCallStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteCallStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteCallStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`CallStore on ${name}`, () => {
      test('keeps the first call of a key, whole, whatever comes after it', async () => {
        const { store, close } = await open()
        const first = call('c1')
        expect(value(await store.open(first))).toEqual(first)
        const again = call('c1', { input: { service: 'other' }, status: 'allowed' })
        expect(value(await store.open(again))).toEqual(first)
        expect(value(await store.get(first))).toEqual(first)
        // The same identifier from another caller is another call.
        const other = call('c1', { caller: 'program:ada:key:p1', rights: ['agents', 'skill.use'] })
        expect(value(await store.open(other))).toEqual(other)
        expect(value(await store.get({ caller: 'agent:a1', callId: 'c2' }))).toBeNull()
        await close()
      })

      test('moves a call once from the status asked for', async () => {
        const { store, close } = await open()
        value(await store.open(call('c1')))
        const moves = await Promise.all(
          ['one', 'two', 'three'].map((reason) =>
            store.move(call('c1'), ['waiting'], { status: 'denied', wait: null, reason }, t1),
          ),
        )
        const moved = moves.map(value).filter((it) => it !== null)
        expect(moved).toHaveLength(1)
        expect(moved[0]).toMatchObject({ status: 'denied', wait: null, updatedAt: t1 })
        expect(value(await store.get(call('c1')))).toEqual(moved[0]!)
        expect(value(await store.move(call('c9'), ['waiting'], {}, t1))).toBeNull()
        await close()
      })

      test('keeps what the service needs to go on, then its result', async () => {
        const { store, close } = await open()
        value(await store.open(call('c1', { status: 'running', wait: null })))
        const wait = { for: 'sign-in', connector: 'n1', account: 'x1', name: 'Notes' } as const
        const paused = value(
          await store.move(
            call('c1'),
            ['running'],
            { status: 'waiting', wait, state: { connector: 'n1' }, joint: true },
            t1,
          ),
        )
        expect(paused).toMatchObject({ wait, state: { connector: 'n1' }, joint: true })
        const ended = value(
          await store.move(
            call('c1'),
            ['waiting'],
            { status: 'done', wait: null, state: null, result: { value: { id: 'n1' } } },
            t1,
          ),
        )
        // What the person accepted stays with the call until its end.
        expect(ended).toMatchObject({
          joint: true,
          wait: null,
          state: null,
          result: { value: { id: 'n1' } },
        })
        await close()
      })

      test("lists a person's waiting calls, the oldest first", async () => {
        const { store, close } = await open()
        value(await store.open(call('later', { createdAt: t1 })))
        value(await store.open(call('first')))
        value(await store.open(call('agreed', { status: 'allowed', wait: null })))
        value(await store.open(call('theirs', { person: 'bob', caller: 'agent:b1' })))
        expect(value(await store.waiting('ada')).map((it) => it.callId)).toEqual(['first', 'later'])
        await close()
      })

      test("lists a caller's calls that have not run, the oldest first", async () => {
        const { store, close } = await open()
        value(await store.open(call('agreed', { status: 'allowed', wait: null, createdAt: t1 })))
        value(await store.open(call('waits')))
        value(await store.open(call('ended', { status: 'done', wait: null })))
        value(await store.open(call('refused', { status: 'denied', wait: null })))
        value(await store.open(call('other', { caller: 'program:ada:key:p1' })))
        expect(value(await store.pending('agent:a1')).map((it) => it.callId)).toEqual([
          'waits',
          'agreed',
        ])
        await close()
      })

      test('erases the calls of a caller, then those of a person, and no other', async () => {
        const { store, close } = await open()
        value(await store.open(call('c1')))
        value(await store.open(call('c2', { caller: 'program:ada:key:p1' })))
        value(await store.open(call('c3', { person: 'bob', caller: 'agent:b1' })))
        value(await store.forgetCaller('agent:a1'))
        expect(value(await store.waiting('ada')).map((it) => it.callId)).toEqual(['c2'])
        value(await store.forgetPerson('ada'))
        expect(value(await store.waiting('ada'))).toEqual([])
        expect(value(await store.waiting('bob'))).toHaveLength(1)
        await close()
      })

      test("takes back a caller's calls that wait for the person, and none that was answered", async () => {
        const { store, close } = await open()
        for (const [id, status] of [
          ['waits', 'waiting'],
          ['agreed', 'allowed'],
          ['refused', 'denied'],
          ['runs', 'running'],
          ['ended', 'done'],
        ] as const)
          value(await store.open(call(id, { status })))
        value(await store.open(call('other', { caller: 'agent:b1' })))
        value(await store.withdraw('agent:a1'))
        const left = async (callId: string) =>
          value(await store.get({ caller: 'agent:a1', callId }))?.status ?? null
        expect(
          await Promise.all(['waits', 'agreed', 'refused', 'runs', 'ended'].map(left)),
        ).toEqual([null, 'allowed', 'denied', 'running', 'done'])
        expect(value(await store.waiting('ada')).map(({ callId }) => callId)).toEqual(['other'])
        // Taken back, it can no longer be answered, and the same call asks anew.
        expect(
          value(await store.move(call('waits'), ['waiting'], { status: 'running' }, t1)),
        ).toBeNull()
        expect(value(await store.open(call('waits')))).toMatchObject({ status: 'waiting' })
        await close()
      })

      test('erases the named calls of a caller, however many, whose identifiers then name new ones', async () => {
        const { store, close } = await open()
        const many = Array.from({ length: 250 }, (_, i) => `c${i}`)
        for (const id of [...many, 'kept']) value(await store.open(call(id)))
        value(await store.open(call('c0', { caller: 'agent:b1' })))
        value(await store.forgetCalls('agent:a1', [...many, 'never opened']))
        value(await store.forgetCalls('agent:a1', []))
        expect(
          value(await store.waiting('ada')).map(({ caller, callId }) => [caller, callId]),
        ).toEqual([
          ['agent:a1', 'kept'],
          ['agent:b1', 'c0'],
        ])
        const again = call('c0', { input: { service: 'other' }, status: 'allowed', wait: null })
        expect(value(await store.open(again))).toEqual(again)
        await close()
      })

      test('answers with a failure when the storage is gone', async () => {
        const { store, close } = await open()
        await close()
        expect(await store.get(call('c1'))).toMatchObject({
          ok: false,
          failure: { _tag: 'StorageUnavailable' },
        })
      })
    })
  }
}
