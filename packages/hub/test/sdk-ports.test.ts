// The SDK's conformance suites against the adapters of its ports that the hub writes (ADR 0010):
// the model the harness receives, wrapped in the quotas and the pinned memory, and the Machines
// MCP as an agent's tools.

import { describe, test } from 'bun:test'
import { type ModelPort, modelFromPromise } from '@workers-intelligence-commons/harness'
import {
  callTool,
  CONFORMANCE_USAGE,
  modelConformance,
  type ModelScenario,
  reply,
  runSuite,
  scriptedModel,
  toolsConformance,
} from '@workers-intelligence-commons/testing'
import { withPinnedMemory } from '../src/agents/compaction.ts'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import { machineCalls } from '../src/machines/calls.ts'
import type { MachineStore } from '../src/machines/port.ts'
import { machinesTools } from '../src/machines/tools.ts'
import { quotaModel, tokenCost } from '../src/quotas/model.ts'
import type { Quotas } from '../src/quotas/port.ts'
import { ok } from '../src/result.ts'

/** The fake provider of each scenario the model suite asks for. */
function scenarioModel(scenario: ModelScenario): ModelPort {
  switch (scenario) {
    case 'text':
      return scriptedModel(() => reply('Hello.'), { usage: () => CONFORMANCE_USAGE })
    case 'tool_call':
      return scriptedModel(() => callTool('k1', 'echo', { text: 'hi' }))
    case 'failure':
      return scriptedModel(() => ({ error: 'refused' }))
    case 'cut_short':
      return scriptedModel(() => ({ cutShort: 'output_limit' }))
    case 'endless':
      return modelFromPromise({
        contextSize: 1000,
        reasoningLevels: [],
        async *stream(_request, signal) {
          while (true) {
            signal.throwIfAborted()
            await new Promise((resolve) => setTimeout(resolve, 1))
            yield { type: 'text_delta', text: 'more ' }
          }
        },
      })
  }
}

/** Quotas with room left at every level, which record what they are given. */
const roomyQuotas: Quotas = {
  check: async () => ok([]),
  record: async () => ok(undefined),
  setCap: async () => ok(undefined),
  takeWake: async () => ok(1),
  setWakeLimit: async () => ok(undefined),
}

const prices = { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 }

runSuite(
  modelConformance('quotaModel', (scenario) =>
    quotaModel(scenarioModel(scenario), {
      quotas: roomyQuotas,
      pathOf: async () => ({ ok: true, value: ['person:ada'] }),
      cost: tokenCost(prices),
      now: () => new Date(),
      unrecorded: () => undefined,
    }),
  ),
  { describe, test },
)

runSuite(
  modelConformance('withPinnedMemory', (scenario) =>
    withPinnedMemory(scenarioModel(scenario), async () => 'The person is Ada.'),
  ),
  { describe, test },
)

const now = () => new Date()

const store = {
  machines: async () => ok([]),
  machinesFor: async () => ok([]),
  endpoints: async () => ok([]),
} as unknown as MachineStore

runSuite(
  toolsConformance('machinesTools', () => {
    const links = inProcessLinks()
    return {
      tools: machinesTools(
        {
          store,
          links,
          calls: machineCalls({ store, links, now }),
          now,
          backgroundCalls: {
            start: async () => ok(undefined),
            resume: async () => ok(0),
          },
        },
        { owner: 'ada', conversationId: 'c1' },
      ),
      call: { tool: 'machines__list_machines', input: {} },
    }
  }),
  { describe, test },
)
