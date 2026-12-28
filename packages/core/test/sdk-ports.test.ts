// The SDK's conformance suites against the adapters of its ports that Wica writes (ADR 0010):
// the model the harness receives, wrapped in the quotas, the pinned memory and the authorization;
// the answers the person set; Wica's own tools, the tools behind the authorization, the
// Connectors and the Machines MCP as an agent's tools.

import { EVERY_GRANT } from '../src/authz/port.ts'
import { describe, test } from 'bun:test'
import { type ModelPort, modelFromPromise } from '@workers-intelligence-commons/harness'
import {
  callTool,
  CONFORMANCE_USAGE,
  fakeTools,
  modelConformance,
  type ModelScenario,
  permissionsConformance,
  reply,
  runSuite,
  scriptedModel,
  toolsConformance,
} from '@workers-intelligence-commons/testing'
import { gatedTools, answeredPermissions } from '../src/agents/assemble.ts'
import type { Conversation } from '../src/agents/port.ts'
import { agentTools } from '../src/agents/tools.ts'
import type { Authorization } from '../src/authz/port.ts'
import type { Connector } from '../src/connectors/port.ts'
import { connectorTools } from '../src/connectors/tools.ts'
import { authorizedModel, modelResource } from '../src/models/access.ts'
import { sqliteAgentsStorage } from '../src/platform/sqlite.ts'
import { toolsFromPromise } from '@workers-intelligence-commons/harness'
import { databases } from './storage.ts'
import { fakeConnectorServer, MCP_URL } from './connectors/fake-server.ts'
import { withPinnedMemory } from '../src/agents/compaction.ts'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import { machineCalls } from '../src/machines/calls.ts'
import type { MachineStore } from '../src/machines/port.ts'
import { machinesTools } from '../src/machines/tools.ts'
import { quotaModel, tokenCost } from '../src/quotas/model.ts'
import type { Quotas } from '../src/quotas/port.ts'
import { deciding } from '../src/permissions/deciding.ts'
import type { Answer } from '../src/permissions/port.ts'
import { fail, ok } from '../src/result.ts'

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
  spending: async () => ok([]),
  record: async () => ok(undefined),
  setCap: async () => ok(undefined),
  ownLimits: async () => ok({ cap: null, dailyWakes: null }),
  takeWake: async () => ok(1),
  setWakeLimit: async () => ok(undefined),
  forget: async () => ok(undefined),
}

const prices = { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 }

runSuite(
  modelConformance('quotaModel', (scenario) =>
    quotaModel(scenarioModel(scenario), {
      quotas: roomyQuotas,
      pathOf: async () => ({ ok: true, value: [{ kind: 'person', id: 'ada' }] }),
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

/** An agent's conversation, as the store keeps it. */
const conversation = (id: string): Conversation => ({
  id,
  owner: 'ada',
  organizationId: null,
  agent: 'agent',
  madeBy: null,
  place: null,
  title: 'Helper',
  instructions: '',
  model: null,
  reasoning: null,
  toolMode: 'fixed',
  stopped: false,
  webhookToken: null,
  rewrites: 0,
  branch: 0,
  branches: [],
  earlier: [],
  grants: { ...EVERY_GRANT, connector: [] },
  toolsChanged: false,
  folder: null,
  favorite: false,
  hidden: false,
  deletedAt: null,
  createdAt: new Date(),
})

/** An authorization that lets everyone do everything. */
const allowAll = { may: async () => ok(true) } as unknown as Authorization

runSuite(
  modelConformance('authorizedModel', (scenario) =>
    authorizedModel(scenarioModel(scenario), allowAll, conversation('c1'), [
      ['model.use', modelResource({ kind: 'instance' }, 'test')],
    ]),
  ),
  { describe, test },
)

/** The answers of the person on the tool `echo`, or none that can be read. */
const answering = (answer: Answer | null | 'unreadable') =>
  deciding({
    store: {
      reaching: async () =>
        answer === 'unreadable'
          ? fail({ _tag: 'StorageUnavailable', cause: 'gone' })
          : ok(
              answer === null
                ? []
                : [{ level: { kind: 'person', personId: 'ada' }, on: { action: 'echo' }, answer }],
            ),
    },
  })

runSuite(
  permissionsConformance(
    'answeredPermissions',
    (scenario) =>
      answeredPermissions(
        answering(
          ({ failure: 'unreadable', pending: null, allow: 'yolo', deny: 'no' } as const)[scenario],
        ),
        conversation('c1'),
      ),
    { scenarios: ['allow', 'deny', 'pending', 'failure'] },
  ),
  { describe, test },
)

runSuite(
  toolsConformance('gatedTools', () => ({
    tools: gatedTools(fakeTools(), async () => ok(true)),
    call: { tool: 'echo', input: { text: 'hi' } },
  })),
  { describe, test },
)

runSuite(
  toolsConformance('agentTools', async () => {
    const { db } = await databases.sqlite()
    const storage = sqliteAgentsStorage(db)(async () => undefined)
    const agent = conversation('c1')
    return {
      tools: toolsFromPromise(
        agentTools(agent, {
          store: storage.store,
          readJournal: async () => [],
          notifier: {
            notify: async () => ok({ kind: 'sent', places: 0 }),
            sendDue: async () => ok(0),
            nextAt: async () => ok(null),
            waiting: async () => ok([]),
            settle: () => undefined,
            test: async () => ok([]),
          },
        }),
      ),
      call: { tool: 'list_timers', input: {} },
    }
  }),
  { describe, test },
)

runSuite(
  toolsConformance('connectorTools', () => {
    const server = fakeConnectorServer({ auth: 'none' })
    const at = new Date()
    const notes: Connector = {
      id: 'notes',
      name: 'notes',
      url: MCP_URL,
      catalogId: null,
      machineId: null,
      placement: {
        owner: { kind: 'person', personId: 'ada' },
        visibility: { level: 'private' },
      },
      accounts: [
        {
          id: 'notes-account',
          connectorId: 'notes',
          label: 'notes',
          auth: 'none',
          status: 'ready',
          client: null,
          createdBy: 'ada',
          createdAt: at,
          updatedAt: at,
        },
      ],
      createdBy: 'ada',
      createdAt: at,
      updatedAt: at,
    }
    const connectors = connectorTools({
      store: { visibleTo: async () => ok([notes]), updateAccount: async () => ok(undefined) },
      authorization: allowAll,
      organizationsOf: async () => ok([]),
      notify: async () => undefined,
      now: () => new Date(),
      fetch: server.fetch,
    } as never)
    return {
      tools: connectors.forAgent({
        ...conversation('c1'),
        grants: { ...EVERY_GRANT, connector: ['notes'] },
      }),
      call: { tool: 'notes__search', input: { query: 'tax' } },
    }
  }),
  { describe, test },
)
