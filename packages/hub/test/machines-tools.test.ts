// The Machines MCP as an agent's tools: an awaited call fails at once on an offline machine, and a
// background call is kept in the storage, waits for its machine up to its deadline, then wakes the
// agent with its outcome, even when the hub restarted in between (ADR 0012, 0014).

import { expect, test } from 'bun:test'
import { listedTools } from '@workers-intelligence-commons/harness'
import { Effect } from 'effect'
import {
  type BackgroundMachineCallsDeps,
  backgroundMachineCalls,
  LOST_ANSWER,
} from '../src/machines/background.ts'
import { sqliteMachineStore } from '../src/machines/adapters/sqlite/store.ts'
import { machineCalls } from '../src/machines/calls.ts'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import type {
  BackgroundCall,
  MachineConnection,
  MachineStore,
  ToolResult,
} from '../src/machines/port.ts'
import { machinesTools } from '../src/machines/tools.ts'
import { fail, ok } from '../src/result.ts'
import { databases } from './storage.ts'

const now = new Date('2026-12-05T10:00:00.000Z')
const later = (ms: number) => new Date(now.getTime() + ms)

/** A SQLite store holding Ada's machine `laptop`, as `m1`. */
async function storeWithLaptop() {
  const { db, close } = await databases.sqlite()
  const store = sqliteMachineStore(db)
  await store.createPairing({
    id: 'p1',
    code: 'AAAA-BBBB',
    secretHash: 'h',
    name: 'laptop',
    suite: 's',
    publicKey: 'k',
    description: null,
    callback: null,
    createdAt: now,
    expiresAt: later(60_000),
    machineId: null,
  })
  await store.approvePairing({ code: 'AAAA-BBBB', owner: 'ada', machineId: 'm1', now })
  return { store, close }
}

/** A connected machine that answers every call with `answer`, and records what it received. */
function laptop(answer: (tool: string) => Promise<ToolResult>) {
  const received: { tool: string; input: Record<string, unknown> }[] = []
  const link: MachineConnection = {
    machineId: 'm1',
    owner: 'ada',
    async call(tool, input) {
      received.push({ tool, input })
      return answer(tool)
    },
    pushLocalServers: () => undefined,
    close: () => undefined,
  }
  return { link, received }
}

const built = async (): Promise<ToolResult> => ({ content: [{ type: 'text', text: 'built' }] })

/** One process of the hub: its links, its background calls, and the outcomes it delivered. */
function hubProcess(
  store: MachineStore,
  options: {
    readonly clock?: () => Date
    readonly outcome?: BackgroundMachineCallsDeps['outcome']
    readonly holder?: string
  } = {},
) {
  const clock = options.clock ?? (() => now)
  const links = inProcessLinks()
  const calls = machineCalls({ store, links, now: clock })
  const outcomes: unknown[][] = []
  const work: Promise<unknown>[] = []
  const background = backgroundMachineCalls({
    store,
    links,
    calls,
    now: clock,
    holder: options.holder ?? crypto.randomUUID(),
    background: (w) => void work.push(w),
    outcome:
      options.outcome ??
      (async (...args) => {
        outcomes.push(args)
        return ok(undefined)
      }),
  })
  const tools = machinesTools(
    { store, links, calls, now: clock, backgroundWaitMs: 60_000, backgroundCalls: background },
    { owner: 'ada', conversationId: 'agent1' },
  )
  const run = (callId: string, mode: 'awaited' | 'background') =>
    Effect.runPromise(
      tools.run({
        conversationId: 'agent1',
        callId,
        tool: 'machines__run_command',
        input: { machine: 'laptop', command: 'make' },
        mode,
        at: clock().toISOString(),
      }),
    )
  return { links, background, tools, run, outcomes, settled: () => Promise.allSettled(work) }
}

test('only the tools that act on a machine may run in the background', async () => {
  const { store, close } = await storeWithLaptop()
  const { tools } = hubProcess(store)
  const specs = listedTools(await Effect.runPromise(tools.list('agent1')))
  expect(specs.find((s) => s.name === 'machines__run_command')?.modes).toEqual([
    'awaited',
    'background',
  ])
  expect(specs.find((s) => s.name === 'machines__list_machines')?.modes).toEqual(['awaited'])
  await close()
})

test('a background call is kept with its deadline, waits for the machine, then wakes its agent', async () => {
  const { store, close } = await storeWithLaptop()
  const hub = hubProcess(store)
  expect(await hub.run('c1', 'awaited')).toMatchObject({ type: 'done', isError: true })

  expect(await hub.run('c2', 'background')).toEqual({ type: 'running' })
  expect(await store.backgroundCalls()).toEqual(
    ok([
      {
        conversationId: 'agent1',
        callId: 'c2',
        owner: 'ada',
        tool: 'run_command',
        input: { machine: 'laptop', command: 'make' },
        deadline: later(60_000),
        createdAt: now,
        sentAt: null,
        holder: expect.any(String),
        heldUntil: later(60_000),
      },
    ]),
  )
  expect(hub.outcomes).toEqual([])

  // The record says the machine received the call before the machine sees it.
  const sentWhenReceived: (Date | null | undefined)[] = []
  const machine = laptop(async () => {
    const kept = await store.backgroundCalls()
    sentWhenReceived.push(kept.ok ? kept.value[0]?.sentAt : undefined)
    return built()
  })
  hub.links.attach(machine.link)
  await hub.settled()
  expect(machine.received).toEqual([{ tool: 'run_command', input: { command: 'make' } }])
  expect(sentWhenReceived).toEqual([now])
  expect(hub.outcomes).toEqual([['agent1', 'c2', [{ type: 'text', text: 'built' }], false]])
  expect(await store.backgroundCalls()).toEqual(ok([]))
  await close()
})

test('a call that waited for its machine when the hub stopped waits again after the restart', async () => {
  const { store, close } = await storeWithLaptop()
  const before = hubProcess(store)
  await before.run('c1', 'background')
  // The process stops here: its wait is gone, but the record stays.

  const after = hubProcess(store)
  expect(await after.background.resume()).toEqual(ok(1))
  const machine = laptop(built)
  after.links.attach(machine.link)
  await after.settled()
  expect(machine.received).toHaveLength(1)
  expect(after.outcomes).toEqual([['agent1', 'c1', [{ type: 'text', text: 'built' }], false]])
  expect(await store.backgroundCalls()).toEqual(ok([]))
  await close()
})

test("a hub that serves one person takes up only that person's calls after a restart", async () => {
  const { store, close } = await storeWithLaptop()
  await hubProcess(store).run('c1', 'background')

  const bobs = hubProcess(store)
  expect(await bobs.background.resume('bob')).toEqual(ok(0))
  expect(await bobs.background.resume('ada')).toEqual(ok(1))
  await close()
})

test('a call whose deadline passed while the hub was stopped ends without reaching the machine', async () => {
  const { store, close } = await storeWithLaptop()
  await hubProcess(store).run('c1', 'background')

  const after = hubProcess(store, { clock: () => later(120_000) })
  await after.background.resume()
  await after.settled()
  expect(after.outcomes).toEqual([
    [
      'agent1',
      'c1',
      [{ type: 'text', text: 'The machine laptop did not come back in time.' }],
      true,
    ],
  ])
  expect(await store.backgroundCalls()).toEqual(ok([]))
  await close()
})

test('a call the machine received before the hub stopped ends as lost, without running again', async () => {
  const { store, close } = await storeWithLaptop()
  const before = hubProcess(store)
  const hanging = laptop(() => new Promise<ToolResult>(() => undefined))
  before.links.attach(hanging.link)
  await before.run('c1', 'background')
  // Let the call reach the machine, which never answers before the process stops.
  while (hanging.received.length === 0) await Bun.sleep(1)

  // The stopped process held the call for a minute; a process that starts after it takes it up.
  const after = hubProcess(store, { clock: () => later(61_000) })
  const machine = laptop(built)
  after.links.attach(machine.link)
  await after.background.resume()
  await after.settled()
  expect(machine.received).toEqual([])
  expect(after.outcomes).toEqual([['agent1', 'c1', [{ type: 'text', text: LOST_ANSWER }], true]])
  expect(await store.backgroundCalls()).toEqual(ok([]))
  await close()
})

test('two processes on one storage that both wait for a call send it to the machine once', async () => {
  const { store, close } = await storeWithLaptop()
  const first = hubProcess(store)
  await first.run('c1', 'background')
  // A second process starts while the first still waits for the offline machine.
  const second = hubProcess(store)
  expect(await second.background.resume()).toEqual(ok(1))
  // The machine is reachable from both, as through a link shared between processes.
  const machine = laptop(built)
  first.links.attach(machine.link)
  second.links.attach(machine.link)
  await Promise.all([first.settled(), second.settled()])
  expect(machine.received).toHaveLength(1)
  expect([...first.outcomes, ...second.outcomes]).toEqual([
    ['agent1', 'c1', [{ type: 'text', text: 'built' }], false],
  ])
  expect(await store.backgroundCalls()).toEqual(ok([]))
  await close()
})

test('a process that starts leaves a sent call to the running process that holds it', async () => {
  const { store, close } = await storeWithLaptop()
  const first = hubProcess(store)
  const answers: ((result: ToolResult) => void)[] = []
  const slow = laptop(() => new Promise<ToolResult>((resolve) => answers.push(resolve)))
  first.links.attach(slow.link)
  await first.run('c1', 'background')
  while (slow.received.length === 0) await Bun.sleep(1)

  const second = hubProcess(store)
  expect(await second.background.resume()).toEqual(ok(0))
  answers[0]?.({ content: [{ type: 'text', text: 'built' }] })
  await first.settled()
  expect(first.outcomes).toEqual([['agent1', 'c1', [{ type: 'text', text: 'built' }], false]])
  expect(second.outcomes).toEqual([])
  expect(slow.received).toHaveLength(1)
  await close()
})

test('a call the harness runs again under the same identifier reaches the machine once', async () => {
  const { store, close } = await storeWithLaptop()
  const hub = hubProcess(store)
  await hub.run('c1', 'background')
  expect(await hub.run('c1', 'background')).toEqual({ type: 'running' })
  expect(await hub.background.resume()).toEqual(ok(0))
  const machine = laptop(built)
  hub.links.attach(machine.link)
  await hub.settled()
  expect(machine.received).toHaveLength(1)
  expect(hub.outcomes).toHaveLength(1)
  await close()
})

test('a call the storage cannot keep fails at once and never runs', async () => {
  const { store, close } = await storeWithLaptop()
  const refusing: MachineStore = {
    ...store,
    recordBackgroundCall: async () => fail({ _tag: 'StorageUnavailable', cause: 'down' }),
  }
  const hub = hubProcess(refusing)
  const machine = laptop(built)
  hub.links.attach(machine.link)
  expect(await hub.run('c1', 'background')).toEqual({
    type: 'done',
    output: [{ type: 'text', text: 'The hub cannot record the call, so it did not run.' }],
    isError: true,
  })
  await hub.settled()
  expect(machine.received).toEqual([])
  await close()
})

test('a background call that breaks still ends its tool call with an error', async () => {
  const { store, close } = await storeWithLaptop()
  const hub = hubProcess(store)
  const machine = laptop(async () => {
    throw new Error('the link dropped')
  })
  hub.links.attach(machine.link)
  await hub.run('c1', 'background')
  await hub.settled()
  expect(hub.outcomes).toEqual([
    [
      'agent1',
      'c1',
      [
        {
          type: 'text',
          text: 'The connection to laptop dropped during the call; it may have acted.',
        },
      ],
      true,
    ],
  ])
  await close()
})

test('an outcome the storage refused is delivered again, and kept for the next start when it never goes through', async () => {
  const { store, close } = await storeWithLaptop()
  let tries = 0
  const flaky = hubProcess(store, {
    outcome: async () => {
      tries++
      return tries === 1 ? { ok: false } : ok(undefined)
    },
  })
  flaky.links.attach(laptop(built).link)
  await flaky.run('c1', 'background')
  expect((await flaky.settled()).map((s) => s.status)).toEqual(['fulfilled'])
  expect(tries).toBe(2)
  expect(await store.backgroundCalls()).toEqual(ok([]))

  const refused = hubProcess(store, { outcome: async () => ({ ok: false }) })
  refused.links.attach(laptop(built).link)
  await refused.run('c2', 'background')
  expect((await refused.settled()).map((s) => s.status)).toEqual(['rejected'])
  const kept = await store.backgroundCalls()
  expect(kept.ok ? kept.value.map((c: BackgroundCall) => [c.callId, c.sentAt]) : kept).toEqual([
    ['c2', now],
  ])
  await close()
})
