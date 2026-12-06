// The Machines MCP as an agent's tools: an awaited call fails at once on an offline machine, and a
// background call waits for it, then wakes the agent with its outcome (ADR 0012, 0014).

import { expect, test } from 'bun:test'
import { listedTools } from '@workers-intelligence-commons/harness'
import { Effect } from 'effect'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import type { MachineCall, MachineCalls, MachineStore } from '../src/machines/port.ts'
import { type MachinesToolsDeps, machinesTools } from '../src/machines/tools.ts'
import { ok } from '../src/result.ts'

const now = new Date('2026-12-05T10:00:00.000Z')

function fakeCalls() {
  const made: MachineCall[] = []
  const { promise: released, resolve: release } = Promise.withResolvers<void>()
  const calls: MachineCalls = {
    find: async () => {
      throw new Error('not used')
    },
    async call(call) {
      made.push(call)
      if (call.mode.kind === 'awaited')
        return { ok: false, failure: { _tag: 'MachineOffline', machine: call.machine } }
      await released
      return ok({ content: [{ type: 'text', text: 'built' }] })
    },
  }
  return { calls, made, release }
}

test('a background call waits for the machine and wakes its agent with the outcome', async () => {
  const { calls, made, release } = fakeCalls()
  const outcomes: unknown[] = []
  const work: Promise<unknown>[] = []
  const tools = machinesTools(
    {
      store: {} as MachineStore,
      links: inProcessLinks(),
      calls,
      now: () => now,
      backgroundWaitMs: 60_000,
      background: (w) => void work.push(w),
      outcome: async (...args) => void outcomes.push(args),
    },
    { owner: 'ada', conversationId: 'agent1' },
  )
  const specs = await Effect.runPromise(tools.list('agent1'))
  const run = listedTools(specs).find((s) => s.name === 'machines__run_command')
  expect(run?.modes).toEqual(['awaited', 'background'])

  const request = {
    conversationId: 'agent1',
    tool: 'machines__run_command',
    input: { machine: 'laptop', command: 'make' },
    at: now.toISOString(),
  }
  const awaited = await Effect.runPromise(tools.run({ ...request, callId: 'c1', mode: 'awaited' }))
  expect(awaited).toMatchObject({ type: 'done', isError: true })

  const started = await Effect.runPromise(
    tools.run({ ...request, callId: 'c2', mode: 'background' }),
  )
  expect(started).toEqual({ type: 'running' })
  expect(made[1]?.mode).toEqual({
    kind: 'background',
    deadline: new Date(now.getTime() + 60_000),
  })
  expect(outcomes).toEqual([])
  release()
  await Promise.all(work)
  expect(outcomes).toEqual([['agent1', 'c2', [{ type: 'text', text: 'built' }], false]])
})

function backgroundTools(calls: MachineCalls, outcome: MachinesToolsDeps['outcome']) {
  const work: Promise<unknown>[] = []
  const tools = machinesTools(
    {
      store: {} as MachineStore,
      links: inProcessLinks(),
      calls,
      now: () => now,
      background: (w) => void work.push(w),
      outcome,
    },
    { owner: 'ada', conversationId: 'agent1' },
  )
  const start = () =>
    Effect.runPromise(
      tools.run({
        conversationId: 'agent1',
        tool: 'machines__run_command',
        input: { machine: 'laptop', command: 'make' },
        at: now.toISOString(),
        callId: 'c1',
        mode: 'background',
      }),
    )
  return { start, settled: () => Promise.allSettled(work) }
}

test('a background call that breaks still ends its tool call with an error', async () => {
  const outcomes: unknown[] = []
  const broken: MachineCalls = {
    find: async () => {
      throw new Error('not used')
    },
    call: async () => {
      throw new Error('the link dropped')
    },
  }
  const { start, settled } = backgroundTools(broken, async (...args) => {
    outcomes.push(args)
    return ok(undefined)
  })
  await start()
  await settled()
  expect(outcomes).toEqual([
    [
      'agent1',
      'c1',
      [{ type: 'text', text: 'The call on the machine failed: Error: the link dropped' }],
      true,
    ],
  ])
})

test('an outcome the storage refused is delivered again, and reported when it never goes through', async () => {
  const { calls, release } = fakeCalls()
  release()
  let tries = 0
  const flaky = backgroundTools(calls, async () => {
    tries++
    return tries === 1 ? { ok: false } : ok(undefined)
  })
  await flaky.start()
  expect((await flaky.settled()).map((s) => s.status)).toEqual(['fulfilled'])
  expect(tries).toBe(2)

  const refused = backgroundTools(calls, async () => ({ ok: false }))
  await refused.start()
  expect((await refused.settled()).map((s) => s.status)).toEqual(['rejected'])
})
