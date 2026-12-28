import { describe, expect, test } from 'bun:test'
import { accessRows } from '../access-rows.ts'
import { withCast } from '../known-rows.ts'
import { createMcpHandler, Server } from '@modelcontextprotocol/server'
import type { ForwardHead } from '../protocol/index.ts'
import { fail, ok, type Result } from '../result.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { durableObjectLinks, receiveLinkRequest } from './adapters/durable-object/links.ts'
import { httpLinks } from './adapters/http/links.ts'
import { type InProcessLinks, inProcessLinks } from './adapters/in-process/links.ts'
import { postgresMachineStore } from './adapters/postgres/store.ts'
import { type PostgresNotifications, postgresLinks } from './adapters/postgres-notify/links.ts'
import { sqliteMachineStore } from './adapters/sqlite/store.ts'
import type {
  BackgroundCall,
  ForwardFailure,
  ForwardRequest,
  ForwardResponse,
  LinkHost,
  LocalServerConfig,
  MachineConnection,
  MachineDescription,
  MachineLinks,
  MachineStore,
  Pairing,
  ToolResult,
} from './port.ts'

type OpenStore = () => Promise<{
  store: MachineStore
  accesses: ReturnType<typeof accessRows>
  close: () => Promise<void>
}>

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
export function machineStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresMachineStore(db), accesses: accessRows(db, 'machine'), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteMachineStore(db), accesses: accessRows(db, 'machine'), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteMachineStore(db), accesses: accessRows(db, 'machine'), close }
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
          visibility: { level: 'private' } as const,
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

      test('a closed pairing can no longer be approved, and closing changes no approved one', async () => {
        const { store, close } = await open()
        await store.createPairing(pairing())
        await store.createPairing(pairing({ id: 'pairing-2', code: 'AAAA-BBBB' }))
        await store.approvePairing({ code: 'AAAA-BBBB', owner: 'ada', machineId: 'm2', now: at(4) })
        expect(await store.closePairing('pairing-1', at(5))).toEqual({ ok: true, value: undefined })
        expect(await store.closePairing('pairing-2', at(5))).toEqual({ ok: true, value: undefined })
        expect(
          tag(
            await store.approvePairing({
              code: 'K7QF-3MZD',
              owner: 'ada',
              machineId: 'm1',
              now: at(6),
            }),
          ),
        ).toBe('PairingClosed')
        expect(await store.machine('m1')).toEqual({ ok: true, value: null })
        const approved = await store.pairing('pairing-2')
        expect(approved.ok && approved.value?.machineId).toBe('m2')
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
        // The pairing that created it goes too, with the name and key it held; the others stay.
        expect(await store.pairing('p1')).toEqual({ ok: true, value: null })
        const other = await store.pairing('p2')
        expect(other.ok && other.value?.machineId).toBe('m2')
        await close()
      })

      test('finds the machines of a person, and those shared with their organizations or everyone', async () => {
        const { store, accesses, close } = await open()
        for (const [i, owner, machineName] of [
          [1, 'ada', 'server'],
          [2, 'ada', 'laptop'],
          [3, 'bob', 'desktop'],
          [4, 'carl', 'rig'],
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
        const names = (found: Awaited<ReturnType<typeof store.machinesFor>>) =>
          found.ok ? found.value.map((m) => m.name) : found
        expect(names(await store.machinesFor('bob', ['acme']))).toEqual(['desktop'])
        const acme = { kind: 'organization', organizationId: 'acme' } as const
        const given = { level: 'use', givenBy: null, givenAt: new Date(0) } as const
        await accesses.give('m1', { to: acme, ...given })
        await accesses.give('m4', { to: { kind: 'everyone' }, ...given })
        expect(names(await store.machinesFor('bob', ['acme']))).toEqual([
          'desktop',
          'rig',
          'server',
        ])
        expect(names(await store.machinesFor('bob', ['other']))).toEqual(['desktop', 'rig'])
        expect(names(await store.machinesFor('ada', []))).toEqual(['laptop', 'rig', 'server'])
        expect(await store.machine('m1')).toMatchObject({
          ok: true,
          value: { visibility: { level: 'organization', organizationId: 'acme' } },
        })
        await accesses.take('m1', acme)
        expect(names(await store.machinesFor('bob', ['acme']))).toEqual(['desktop', 'rig'])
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
          askedBy: ['bob'],
          bootId: 'boot-1',
          createdAt: at(7),
        }
        await store.recordTask(task)
        expect(await store.tasks('m1')).toEqual({ ok: true, value: [task] })
        const other = { ...task, taskId: 'other', askedBy: null, createdAt: at(8) }
        await store.recordTask(other)
        expect(await store.startedTasks()).toEqual({ ok: true, value: [task, other] })
        expect(await store.removeTask('m1', 'other')).toEqual({ ok: true, value: undefined })
        expect(await store.removeTask('m1', 'other')).toEqual({ ok: true, value: undefined })
        expect(await store.startedTasks()).toEqual({ ok: true, value: [task] })
        // One whose conversation was put away is kept under none, and no other is.
        const apart = { ...task, taskId: 'apart', createdAt: at(8) }
        await store.recordTask({ ...apart, conversationId: 'c2' })
        expect(await store.leaveTasks(['c2', 'nobody'])).toEqual({ ok: true, value: undefined })
        const left = { ...apart, conversationId: null }
        expect(await store.tasks('m1')).toEqual({ ok: true, value: [task, left] })
        await store.recordTask({ ...left, taskId: 'late' })
        expect(await store.tasks('m1')).toEqual({
          ok: true,
          value: [task, left, { ...left, taskId: 'late' }].toSorted(
            (a, b) =>
              a.createdAt.getTime() - b.createdAt.getTime() || a.taskId.localeCompare(b.taskId),
          ),
        })
        await store.removeTask('m1', 'apart')
        await store.removeTask('m1', 'late')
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

      test('holds the endpoints of each person, and only their owner removes one', async () => {
        const { store, close } = await open()
        const tunnel = {
          id: 'e1',
          owner: 'ada',
          name: 'tunnel',
          url: 'https://ada.example.ts.net/mcp',
          createdAt: at(1),
        }
        const server = { ...tunnel, id: 'e2', name: 'build-server', url: 'http://10.0.0.2/mcp' }
        expect(tag(await store.putEndpoint(tunnel))).toBe('ok')
        expect(tag(await store.putEndpoint(server))).toBe('ok')
        await store.putEndpoint({ ...tunnel, id: 'e3', owner: 'bob' })
        expect(await store.endpoint('e1')).toEqual({ ok: true, value: tunnel })
        expect(await store.endpoint('none')).toEqual({ ok: true, value: null })
        expect(await store.endpoints('ada')).toEqual({ ok: true, value: [server, tunnel] })
        expect(tag(await store.removeEndpoint('bob', 'e1'))).toBe('NotFound')
        expect(tag(await store.removeEndpoint('ada', 'e1'))).toBe('ok')
        expect(await store.endpoint('e1')).toEqual({ ok: true, value: null })
        await close()
      })

      test('keeps background calls by deadline until their outcome is delivered', async () => {
        const { store, close } = await open()
        const call = (callId: string, deadline: Date): BackgroundCall => ({
          conversationId: 'c1',
          callId,
          askedBy: ['bob'],
          owner: 'ada',
          tool: 'run_command',
          input: { machine: 'laptop', command: 'make', env: { CI: '1' } },
          deadline,
          createdAt: at(1),
          sentAt: null,
          holder: null,
          heldUntil: null,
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

        expect(await store.markBackgroundCallSent('c1', 'soon', at(2))).toEqual({
          ok: true,
          value: true,
        })
        // Marked once: a second process that tries sends nothing.
        expect(await store.markBackgroundCallSent('c1', 'soon', at(3))).toEqual({
          ok: true,
          value: false,
        })
        expect(tag(await store.markBackgroundCallSent('c1', 'nope', at(2)))).toBe('NotFound')
        expect(tag(await store.removeBackgroundCall('c1', 'late'))).toBe('ok')
        expect(tag(await store.removeBackgroundCall('c1', 'late'))).toBe('ok')
        expect(await store.backgroundCalls()).toEqual({
          ok: true,
          value: [{ ...call('soon', at(20)), sentAt: at(2) }, other],
        })
        await close()
      })

      test('gives a background call to one holder at a time, until its hold lapses', async () => {
        const { store, close } = await open()
        await store.recordBackgroundCall({
          conversationId: 'c1',
          callId: 'k1',
          askedBy: ['bob'],
          owner: 'ada',
          tool: 'run_command',
          input: {},
          deadline: at(60),
          createdAt: at(1),
          sentAt: null,
          holder: null,
          heldUntil: null,
        })
        const claim = (holder: string, until: number, now: number) =>
          store.claimBackgroundCall('c1', 'k1', holder, at(until), at(now))
        expect(await claim('a', 10, 1)).toEqual({ ok: true, value: true })
        expect(await claim('b', 20, 5)).toEqual({ ok: true, value: false })
        // The holder renews its own hold.
        expect(await claim('a', 15, 9)).toEqual({ ok: true, value: true })
        expect(await claim('b', 20, 14)).toEqual({ ok: true, value: false })
        // Once the hold lapsed, another takes it.
        expect(await claim('b', 30, 16)).toEqual({ ok: true, value: true })
        expect(await claim('a', 40, 17)).toEqual({ ok: true, value: false })
        expect(await store.claimBackgroundCall('c1', 'none', 'a', at(10), at(1))).toEqual({
          ok: true,
          value: false,
        })
        expect(await store.backgroundCalls()).toMatchObject({
          ok: true,
          value: [{ callId: 'k1', holder: 'b', heldUntil: at(30) }],
        })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        expect(tag(await store.machines('ada'))).toBe('StorageUnavailable')
        expect(tag(await store.createPairing(pairing()))).toBe('StorageUnavailable')
        expect(tag(await store.endpoints('ada'))).toBe('StorageUnavailable')
      })
    })
  }
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * A machine as the links see it: `echo` answers its input, `slow` runs until `release` or until
 * its call is aborted, and `big` answers a large text. Requests it forwards (ADR 0047) go by
 * their path: `/echo` answers the request's body and head, `/stream` sends `one`, then `two` once
 * `releaseStreams` is called, `/big?bytes=n` sends n bytes, `/refuse` is refused by its settings,
 * and `/hang` never answers.
 */
export class FakeMachine {
  readonly calls: { tool: string; input: Record<string, unknown> }[] = []
  readonly pushes: (readonly LocalServerConfig[])[] = []
  aborted = 0
  closed = false
  readonly #running = new Set<(error: Error) => void>()
  readonly #waiting = new Set<() => void>()
  /** The heads of the requests it was asked to forward. */
  readonly forwards: ForwardHead[] = []
  /** How many forwarded requests were aborted or had their response cancelled. */
  forwardsStopped = 0
  /** The bytes `/big` sent so far. */
  bigSent = 0
  readonly #streams = new Set<(error: Error) => void>()
  #streamsReleased = false
  readonly #streamReleases = new Set<() => void>()

  readonly id: string

  constructor(id: string) {
    this.id = id
  }

  run(tool: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> {
    this.calls.push({ tool, input })
    if (tool === 'big') {
      const text = `${BIG_LINE.repeat(20_000)}${String(input.end)}`
      return Promise.resolve({ content: [{ type: 'text', text }] })
    }
    if (tool !== 'slow') {
      return Promise.resolve({ content: [{ type: 'text', text: JSON.stringify({ tool, input }) }] })
    }
    return new Promise((resolve, reject) => {
      const done = () => {
        this.#running.delete(lost)
        this.#waiting.delete(release)
        signal?.removeEventListener('abort', abort)
      }
      const release = () => {
        done()
        resolve({ content: [{ type: 'text', text: 'done' }] })
      }
      const lost = (error: Error) => {
        done()
        reject(error)
      }
      const abort = () => {
        this.aborted++
        lost(new Error('aborted'))
      }
      this.#running.add(lost)
      this.#waiting.add(release)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }

  /** Lets every `/stream` response send its second chunk and end. */
  releaseStreams(): void {
    this.#streamsReleased = true
    for (const release of this.#streamReleases) release()
  }

  forward(
    request: ForwardRequest,
    signal?: AbortSignal,
  ): Promise<Result<ForwardResponse, ForwardFailure>> {
    const { body, ...head } = request
    this.forwards.push(head)
    const url = new URL(head.url)
    const stopped = () => this.forwardsStopped++
    if (url.pathname === '/refuse') {
      return Promise.resolve(
        fail({ _tag: 'Refused', reason: 'DestinationNotAllowed', message: 'not in the settings' }),
      )
    }
    if (url.pathname === '/hang') {
      return new Promise((resolve) => {
        const lost = (cause: Error) => {
          this.#running.delete(lost)
          resolve(fail({ _tag: 'ConnectionLost', cause }))
        }
        this.#running.add(lost)
        signal?.addEventListener('abort', () => {
          stopped()
          lost(new Error('aborted'))
        })
      })
    }
    const respond = (
      headers: [string, string][],
      source: UnderlyingDefaultSource<Uint8Array>,
    ): Promise<Result<ForwardResponse, ForwardFailure>> => {
      let fault: ((error: Error) => void) | null = null
      const stream = new ReadableStream<Uint8Array>(
        {
          start: (controller) => {
            fault = (error) => {
              this.#streams.delete(fault as (error: Error) => void)
              controller.error(error)
            }
            this.#streams.add(fault)
            signal?.addEventListener('abort', () => {
              stopped()
              fault?.(new Error('aborted'))
            })
            return source.start?.(controller)
          },
          pull: (controller) => source.pull?.(controller),
          cancel: () => {
            stopped()
            this.#streams.delete(fault as (error: Error) => void)
          },
        },
        { highWaterMark: 0 },
      )
      return Promise.resolve(ok({ status: 200, statusText: 'OK', headers, body: stream }))
    }
    if (url.pathname === '/echo') {
      const reader = body?.getReader()
      return respond(
        [
          ['x-method', head.method],
          ['x-request-headers', JSON.stringify(head.headers)],
          ['set-cookie', 'a=1'],
          ['set-cookie', 'b=2'],
        ],
        {
          async pull(controller) {
            const read = reader ? await reader.read() : { done: true as const, value: undefined }
            if (read.done) controller.close()
            else controller.enqueue(read.value)
          },
        },
      )
    }
    if (url.pathname === '/stream') {
      let step = 0
      return respond([['content-type', 'text/event-stream']], {
        pull: async (controller) => {
          if (step === 0) {
            step = 1
            return controller.enqueue(encoder.encode('one'))
          }
          if (step === 1) {
            if (!this.#streamsReleased)
              await new Promise<void>((resolve) => {
                const release = () => {
                  this.#streamReleases.delete(release)
                  resolve()
                }
                this.#streamReleases.add(release)
              })
            step = 2
            return controller.enqueue(encoder.encode('two'))
          }
          controller.close()
        },
      })
    }
    if (url.pathname === '/big') {
      const total = Number(url.searchParams.get('bytes'))
      return respond([['content-type', 'application/octet-stream']], {
        pull: (controller) => {
          if (this.bigSent >= total) return controller.close()
          const size = Math.min(64 * 1024, total - this.bigSent)
          controller.enqueue(Uint8Array.from({ length: size }, (_, i) => (this.bigSent + i) % 251))
          this.bigSent += size
        },
      })
    }
    return Promise.resolve(fail({ _tag: 'Failed', message: `no fake service at ${url.pathname}` }))
  }

  /** Whether a `slow` call is running. */
  get busy(): boolean {
    return this.#waiting.size > 0
  }

  /** Fails every running call and forwarded response, as a socket that drops does. */
  drop(): void {
    for (const lost of this.#running) lost(new Error('the connection dropped'))
    for (const fault of this.#streams) fault(new Error('the connection dropped'))
  }

  /** The machine's connection over a socket, which `host` holds. */
  connection(host: LinkHost): MachineConnection {
    const connection: MachineConnection = {
      machineId: this.id,
      owner: 'ada',
      call: (tool, input, signal) => this.run(tool, input, signal),
      forward: (request, signal) => this.forward(request, signal),
      pushLocalServers: (servers) => void this.pushes.push(servers),
      close: () => {
        this.closed = true
        host.detach(connection)
      },
    }
    return connection
  }
}

const BIG_LINE = 'é✓ "quoted" \n'

/** One adapter's links, and the way a machine connects to them. */
export type LinksWorld = {
  /** The links Wica calls through, from wherever the adapter puts the caller. */
  readonly links: MachineLinks
  /** Connects `machine`, as its socket arriving or its server starting would. */
  connect(machine: FakeMachine): Promise<void> | void
  /** Drops `machine`'s connection, failing its running calls. */
  drop(machine: FakeMachine): void
  /**
   * Whether the machine keeps a connection that carries Local servers and forwarded requests
   * (ADR 0047), and can be closed.
   */
  readonly sockets: boolean
  /**
   * The bytes of a response that the world's own transport reads ahead of its reader, apart from
   * the adapter, such as a client that buffers what a server sends: 0 when there is none.
   */
  readonly readAhead?: number
  close(): Promise<void>
}

async function eventually(check: () => Promise<boolean> | boolean, what: string) {
  const until = Date.now() + 3000
  while (!(await check())) {
    if (Date.now() > until) throw new Error(`${what} did not happen`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Forwards a request to `path` of a service through machine `m1` of `world`. */
const forwardTo = (
  world: LinksWorld,
  path: string,
  init: {
    method?: string
    headers?: [string, string][]
    body?: Uint8Array
    signal?: AbortSignal
  } = {},
) =>
  world.links.forward(
    'm1',
    {
      method: init.method ?? 'GET',
      url: `http://service.test${path}`,
      headers: init.headers ?? [],
      redirect: 'follow',
      body: init.body === undefined ? null : chunked(init.body),
    },
    init.signal,
  )

/** Connects `machine` and waits until the links see it, since forwarding waits for no machine. */
async function connected(world: LinksWorld, machine: FakeMachine) {
  await world.connect(machine)
  await eventually(() => isOnline(world.links, machine.id, true), `${machine.id} online`)
}

/** `bytes` as a stream of pieces of uneven sizes, as a body arrives. */
const chunked = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let from = 0; from < bytes.length; from += 10_007)
        controller.enqueue(bytes.slice(from, from + 10_007))
      controller.close()
    },
  })

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const soon = (ms: number) => new Date(Date.now() + ms)

const isOnline = async (links: MachineLinks, machineId: string, expected: boolean) => {
  const online = await links.online(machineId)
  return online.ok && online.value === expected
}

const socketWorld = (
  links: MachineLinks,
  hostOf: (machineId: string) => LinkHost,
  close: () => Promise<void> = async () => {},
): LinksWorld => {
  const held = new Map<string, MachineConnection>()
  return {
    links,
    sockets: true,
    connect(machine) {
      const connection = machine.connection(hostOf(machine.id))
      held.set(machine.id, connection)
      hostOf(machine.id).attach(connection)
    },
    drop(machine) {
      machine.drop()
      const connection = held.get(machine.id)
      if (connection) hostOf(machine.id).detach(connection)
    },
    close,
  }
}

/** The MCP server of `machine` over Streamable HTTP, as a person's endpoint serves it. */
const serverOf = (machine: FakeMachine) =>
  createMcpHandler(() => {
    const server = new Server(
      { name: machine.id, version: '0.0.0' },
      { capabilities: { tools: {} } },
    )
    server.setRequestHandler('tools/list', async () => ({ tools: [] }))
    server.setRequestHandler('tools/call', async (request, ctx) => {
      const signal = (ctx as { mcpReq?: { signal?: AbortSignal } }).mcpReq?.signal
      const input = (request.params.arguments ?? {}) as Record<string, unknown>
      return (await machine.run(request.params.name, input, signal)) as never
    })
    return server
  })

/** Endpoints served in memory: each machine's MCP server answers at its own address. */
function httpWorld(): LinksWorld {
  const up = new Map<
    string,
    { handler: ReturnType<typeof serverOf>; inflight: Set<(e: Error) => void> }
  >()
  const fakeFetch = (url: string | URL, init?: RequestInit): Promise<Response> => {
    const host = new URL(url).hostname
    const entry = up.get(host.slice(0, host.indexOf('.')))
    if (!entry) return Promise.reject(new TypeError('fetch failed'))
    return new Promise((resolve, reject) => {
      entry.inflight.add(reject)
      entry.handler
        .fetch(new Request(url, init))
        .then(resolve, reject)
        .finally(() => entry.inflight.delete(reject))
    })
  }
  return {
    links: httpLinks({
      endpoint: async (machineId) => ok({ url: `https://${machineId}.endpoints.test/mcp` }),
      fetch: fakeFetch,
      retryMs: 10,
    }),
    sockets: false,
    connect(machine) {
      up.set(machine.id, { handler: serverOf(machine), inflight: new Set() })
    },
    drop(machine) {
      const entry = up.get(machine.id)
      up.delete(machine.id)
      for (const reject of entry?.inflight ?? []) reject(new TypeError('network lost'))
      machine.drop()
    },
    close: async () => {},
  }
}

const tagOf = (result: { ok: boolean; failure?: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure?._tag

const textOf = (result: { ok: boolean; value?: ToolResult }) =>
  result.ok ? ((result.value?.content[0] as { text?: string } | undefined)?.text ?? null) : null

/**
 * Runs the behavior `MachineLinks` promises against every adapter of the port; `remote` adds the
 * adapters that run apart from the suite, such as a Durable Object in Miniflare.
 */
export function machineLinksConformance(
  postgres: () => Promise<{ pg: PostgresNotifications; close: () => Promise<void> }>,
  remote: Readonly<Record<string, () => Promise<LinksWorld>>> = {},
): void {
  const adapters: Record<string, () => Promise<LinksWorld>> = {
    'in-process': async () => {
      const links = inProcessLinks()
      return socketWorld(links, () => links)
    },
    'Durable Object': async () => {
      const locals = new Map<string, InProcessLinks>()
      const local = (machineId: string) => {
        const found = locals.get(machineId) ?? inProcessLinks()
        locals.set(machineId, found)
        return found
      }
      const links = durableObjectLinks({
        get: (machineId) => ({ fetch: (request) => receiveLinkRequest(request, local(machineId)) }),
      })
      return socketWorld(links, local)
    },
    'Postgres LISTEN/NOTIFY': async () => {
      const { pg, close } = await postgres()
      const options = { presenceMs: 50, ackMs: 500 }
      const holding = await postgresLinks(pg, options)
      const calling = await postgresLinks(pg, options)
      if (!holding.ok || !calling.ok) throw new Error('the Postgres links did not start')
      return socketWorld(
        calling.value.links,
        () => holding.value.links,
        async () => {
          await holding.value.close()
          await calling.value.close()
          await close()
        },
      )
    },
    'HTTP endpoint': async () => httpWorld(),
    ...remote,
  }

  for (const [name, open] of Object.entries(adapters)) {
    describe(`MachineLinks on ${name}`, () => {
      test('a call reaches the connected machine and brings back its result', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        await world.connect(machine)
        await eventually(() => isOnline(world.links, 'm1', true), 'm1 online')
        const result = await world.links.call('m1', {
          tool: 'echo',
          input: { path: 'a.txt' },
          wait: null,
        })
        expect(JSON.parse(textOf(result) ?? 'null')).toEqual({
          tool: 'echo',
          input: { path: 'a.txt' },
        })
        expect(machine.calls).toEqual([{ tool: 'echo', input: { path: 'a.txt' } }])
        await world.close()
      })

      test('an awaited call to a machine not connected fails at once with MachineOffline', async () => {
        const world = await open()
        expect(await world.links.online('m1')).toEqual({ ok: true, value: false })
        const result = await world.links.call('m1', { tool: 'echo', input: {}, wait: null })
        expect(tagOf(result)).toBe('MachineOffline')
        await world.close()
      })

      test('a waiting call runs once the machine connects', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        const call = world.links.call('m1', { tool: 'echo', input: { n: 1 }, wait: soon(2000) })
        await sleep(30)
        expect(machine.calls).toEqual([])
        await world.connect(machine)
        expect(tagOf(await call)).toBe('ok')
        expect(machine.calls).toEqual([{ tool: 'echo', input: { n: 1 } }])
        await world.close()
      })

      test('a waiting call ends with DeadlineExceeded when the machine does not come in time', async () => {
        const world = await open()
        const result = await world.links.call('m1', { tool: 'echo', input: {}, wait: soon(60) })
        expect(tagOf(result)).toBe('DeadlineExceeded')
        await world.close()
      })

      test('aborting a waiting call ends it with DeadlineExceeded, and nothing runs', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        const controller = new AbortController()
        const call = world.links.call('m1', {
          tool: 'echo',
          input: {},
          wait: soon(5000),
          signal: controller.signal,
        })
        await sleep(20)
        controller.abort()
        expect(tagOf(await call)).toBe('DeadlineExceeded')
        await world.connect(machine)
        await sleep(50)
        expect(machine.calls).toEqual([])
        await world.close()
      })

      test('aborting a running call ends it with ConnectionLost', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        await world.connect(machine)
        const controller = new AbortController()
        const call = world.links.call('m1', {
          tool: 'slow',
          input: {},
          wait: soon(2000),
          signal: controller.signal,
        })
        await eventually(() => machine.busy, 'the slow call')
        controller.abort()
        expect(tagOf(await call)).toBe('ConnectionLost')
        if (world.sockets) await eventually(() => machine.aborted === 1, 'the abort on the machine')
        await world.close()
      })

      test('a connection that drops during a call ends it with ConnectionLost', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        await world.connect(machine)
        const call = world.links.call('m1', { tool: 'slow', input: {}, wait: soon(2000) })
        await eventually(() => machine.busy, 'the slow call')
        world.drop(machine)
        expect(tagOf(await call)).toBe('ConnectionLost')
        await eventually(() => isOnline(world.links, 'm1', false), 'm1 offline')
        await world.close()
      })

      test('large inputs and results cross whole', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        await world.connect(machine)
        const content = 'ligne “é” ✓\n'.repeat(20_000)
        const result = await world.links.call('m1', {
          tool: 'big',
          input: { content, end: 'fin' },
          wait: soon(5000),
        })
        expect(textOf(result)).toBe(`${BIG_LINE.repeat(20_000)}fin`)
        expect(machine.calls[0]?.input.content).toBe(content)
        await world.close()
      })

      test('each call reaches the machine it names', async () => {
        const world = await open()
        const first = new FakeMachine('m1')
        const second = new FakeMachine('m2')
        await world.connect(first)
        await world.connect(second)
        const [a, b] = await Promise.all([
          world.links.call('m1', { tool: 'echo', input: { to: 1 }, wait: soon(2000) }),
          world.links.call('m2', { tool: 'echo', input: { to: 2 }, wait: soon(2000) }),
        ])
        expect([tagOf(a), tagOf(b)]).toEqual(['ok', 'ok'])
        expect(first.calls).toEqual([{ tool: 'echo', input: { to: 1 } }])
        expect(second.calls).toEqual([{ tool: 'echo', input: { to: 2 } }])
        await world.close()
      })

      test('Local servers and disconnecting reach the connection, and do nothing without one', async () => {
        const world = await open()
        const servers = [{ name: 'git', command: 'uvx', args: ['mcp-server-git'] }]
        expect(await world.links.pushLocalServers('m1', servers)).toEqual(ok(undefined))
        expect(await world.links.disconnect('m1')).toEqual(ok(undefined))
        const machine = new FakeMachine('m1')
        await world.connect(machine)
        await eventually(() => isOnline(world.links, 'm1', true), 'm1 online')
        expect(await world.links.pushLocalServers('m1', servers)).toEqual(ok(undefined))
        expect(await world.links.disconnect('m1')).toEqual(ok(undefined))
        if (world.sockets) {
          await eventually(() => machine.pushes.length === 1 && machine.closed, 'push and close')
          expect(machine.pushes).toEqual([servers])
          await eventually(() => isOnline(world.links, 'm1', false), 'm1 offline')
        }
        await world.close()
      })

      test('a newer connection of a machine replaces the older one, which is closed', async () => {
        const world = await open()
        if (world.sockets) {
          const older = new FakeMachine('m1')
          const newer = new FakeMachine('m1')
          await world.connect(older)
          await world.connect(newer)
          await eventually(() => older.closed, 'the older connection closed')
          const result = await world.links.call('m1', { tool: 'echo', input: {}, wait: soon(2000) })
          expect(tagOf(result)).toBe('ok')
          expect(older.calls).toEqual([])
          expect(newer.calls.length).toBe(1)
        }
        await world.close()
      })

      // ADR 0047: every adapter of the link carries the requests a machine forwards.

      test('a forwarded request reaches the machine, and its response comes back as the machine gave it', async () => {
        const world = await open()
        const machine = new FakeMachine('m1')
        await connected(world, machine)
        if (!world.sockets) {
          // An endpoint is an MCP server, not a machine: it forwards nothing.
          expect(tagOf(await forwardTo(world, '/echo'))).toBe('ForwardingUnavailable')
          return world.close()
        }
        const body = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256)
        const headers: [string, string][] = [
          ['content-type', 'application/octet-stream'],
          ['x-twice', '1'],
          ['x-twice', '2'],
        ]
        const answer = await forwardTo(world, '/echo', { method: 'POST', headers, body })
        if (!answer.ok) throw new Error(`the request failed: ${answer.failure._tag}`)
        expect(answer.value.status).toBe(200)
        expect(answer.value.headers.filter(([header]) => header === 'set-cookie')).toEqual([
          ['set-cookie', 'a=1'],
          ['set-cookie', 'b=2'],
        ])
        expect(await bytesOf(answer.value.body)).toEqual(body)
        expect(machine.forwards).toEqual([
          { method: 'POST', url: 'http://service.test/echo', headers, redirect: 'follow' },
        ])
        await world.close()
      })

      test('a forwarded response streams as the machine sends it', async () => {
        const world = await open()
        if (!world.sockets) return world.close()
        const machine = new FakeMachine('m1')
        await connected(world, machine)
        const answer = await forwardTo(world, '/stream')
        if (!answer.ok) throw new Error(`the request failed: ${answer.failure._tag}`)
        const reader = answer.value.body.getReader()
        // The first part arrives while the machine still holds the second.
        expect(decoder.decode((await reader.read()).value)).toBe('one')
        machine.releaseStreams()
        expect(decoder.decode((await reader.read()).value)).toBe('two')
        expect((await reader.read()).done).toBe(true)
        await world.close()
      })

      test('requests forwarded at the same time do not wait for one another', async () => {
        const world = await open()
        if (!world.sockets) return world.close()
        const machine = new FakeMachine('m1')
        await connected(world, machine)
        const total = 8 * 1024 * 1024 + 2 * (world.readAhead ?? 0)
        const unread = await forwardTo(world, `/big?bytes=${total}`)
        const held = await forwardTo(world, '/stream')
        if (!unread.ok || !held.ok) throw new Error('a request failed')
        const answer = await forwardTo(world, '/echo', {
          method: 'POST',
          body: encoder.encode('still answered'),
        })
        if (!answer.ok) throw new Error(`the request failed: ${answer.failure._tag}`)
        expect(decoder.decode(await bytesOf(answer.value.body))).toBe('still answered')
        // A response nobody reads holds only what its reader let the machine send ahead.
        await sleep(100)
        expect(machine.bigSent).toBeLessThan(total / 2)
        expect((await bytesOf(unread.value.body)).length).toBe(total)
        machine.releaseStreams()
        expect(decoder.decode(await bytesOf(held.value.body))).toBe('onetwo')
        await world.close()
      })

      test('aborting a forwarded request, or cancelling its body, stops it on the machine', async () => {
        const world = await open()
        if (!world.sockets) return world.close()
        const machine = new FakeMachine('m1')
        await connected(world, machine)
        const controller = new AbortController()
        const hanging = forwardTo(world, '/hang', { signal: controller.signal })
        await eventually(() => machine.forwards.length === 1, 'the request on the machine')
        controller.abort()
        expect(tagOf(await hanging)).toBe('ConnectionLost')
        await eventually(() => machine.forwardsStopped === 1, 'the abort on the machine')
        const streaming = await forwardTo(world, '/stream')
        if (!streaming.ok) throw new Error('the request failed')
        const reader = streaming.value.body.getReader()
        await reader.read()
        await reader.cancel()
        await eventually(() => machine.forwardsStopped === 2, 'the cancel on the machine')
        await world.close()
      })

      test("the machine's refusal reaches Wica as it gave it", async () => {
        const world = await open()
        if (!world.sockets) return world.close()
        await connected(world, new FakeMachine('m1'))
        expect(await forwardTo(world, '/refuse')).toEqual({
          ok: false,
          failure: {
            _tag: 'Refused',
            reason: 'DestinationNotAllowed',
            message: 'not in the settings',
          },
        })
        await world.close()
      })

      test('forwarding through a machine not connected fails at once with MachineOffline', async () => {
        const world = await open()
        if (!world.sockets) return world.close()
        expect(tagOf(await forwardTo(world, '/echo'))).toBe('MachineOffline')
        await world.close()
      })

      test('a connection that drops while a response streams breaks its body', async () => {
        const world = await open()
        if (!world.sockets) return world.close()
        const machine = new FakeMachine('m1')
        await connected(world, machine)
        const answer = await forwardTo(world, '/stream')
        if (!answer.ok) throw new Error('the request failed')
        const reader = answer.value.body.getReader()
        await reader.read()
        world.drop(machine)
        // A body cut short never reads as whole.
        expect(
          await reader.read().then(
            () => 'read',
            () => 'broken',
          ),
        ).toBe('broken')
        await world.close()
      })
    })
  }
}
