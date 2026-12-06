// The harness of one agent: its model with the pinned memory, its tools (the hub's own, lineage,
// and the sources the composition gives, such as the Machines MCP and Connectors), the
// permissions of the hub's rules and of its person, and the journal on the sync streams' storage.

import {
  combineTools,
  createHarness,
  type Harness,
  type Item,
  type ModelPort,
  type PermissionsPort,
  PermissionsFailed,
  type PromiseJournal,
  ToolFailed,
  type ToolRun,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import {
  decidePermission,
  type PermissionRule,
} from '@workers-intelligence-commons/harness/permissions'
import {
  LINEAGE_META,
  type LineagePort,
  lineagePermissions,
  lineageTools,
} from '@workers-intelligence-commons/lineage'
import { ASK_USER_TOOL, askUserTools } from '@workers-intelligence-commons/question-tools'
import { Effect } from 'effect'
import { type Action, asAgent, type Authorization, type Resource } from '../authz/port.ts'
import type { Result } from '../result.ts'
import { withPinnedMemory } from './compaction.ts'
import type { Notifier } from './notifier.ts'
import { type Agent, agentResource, type AgentStore, type Embeddings } from './port.ts'
import { AGENT_TOOL_META, agentTools } from './tools.ts'

export type AssembleDeps = {
  readonly store: AgentStore
  readonly notifier: Notifier
  readonly embeddings?: Embeddings
  /** The model an agent calls, with its person's credential and the quotas already around it. */
  readonly model: (agent: Agent) => ModelPort
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: (agent: Agent) => readonly ToolsPort[]
  readonly lineage: LineagePort
  /** Rules of the hub, applied before the person's own. */
  readonly hubRules: readonly PermissionRule[]
  /** Instructions of the hub, before the agent's own. */
  readonly instructions?: string
  /** How long a call waits for a permission or an awaited outcome before it fails. */
  readonly waitMs?: number
  /** How deep a tree of sub-agents grows; no limit when absent. */
  readonly maxDepth?: number
  /**
   * Decides which of its own tools and lineage an agent receives; absent, it receives them all.
   * The sources of `toolSources` come already gated.
   */
  readonly authorization?: Authorization
}

const REFUSED: ToolRun = {
  type: 'done',
  output: [{ type: 'text', text: "The agent's person may not use this tool." }],
  isError: true,
}

/**
 * `tools` behind a decision of the authorization: listed and run only while `allowed` holds, so a
 * conversation never sees a tool its person may not use, and a call to one is refused.
 */
export function gatedTools(
  tools: ToolsPort,
  allowed: () => Promise<Result<boolean, { readonly _tag: string }>>,
): ToolsPort {
  const check = Effect.flatMap(Effect.promise(allowed), (answer) =>
    answer.ok
      ? Effect.succeed(answer.value)
      : Effect.fail(new ToolFailed({ message: "the hub's rights could not be read" })),
  )
  return {
    list: (conversationId) =>
      Effect.flatMap(check, (yes) => (yes ? tools.list(conversationId) : Effect.succeed([]))),
    run: (request) =>
      Effect.flatMap(check, (yes) => (yes ? tools.run(request) : Effect.succeed(REFUSED))),
  }
}

/** `tools` given to `agent` only when its person may do `action` on `resource`. */
export function toolsFor(
  authorization: Authorization | undefined,
  agent: Agent,
  action: Action,
  resource: Resource,
  tools: ToolsPort,
): ToolsPort {
  if (!authorization) return tools
  return gatedTools(tools, () => authorization.may(asAgent(agent), action, resource))
}

/** Rules after the person's: the hub's own tools and lineage pass, anything else waits for the person. */
const DEFAULT_RULES: readonly PermissionRule[] = [
  { name: 'hub-agent-tools', meta: AGENT_TOOL_META, answer: 'allow' },
  { name: 'lineage-tools', meta: LINEAGE_META, answer: 'allow' },
  { name: 'ask-user', tool: ASK_USER_TOOL, answer: 'allow' },
]

/** Answers by the hub's rules, then the person's, then the defaults; otherwise the person decides. */
function rulesOf(deps: AssembleDeps, agent: Agent): PermissionsPort {
  return {
    check: (request) =>
      Effect.flatMap(
        Effect.promise(() => deps.store.permissionRules(agent.owner)),
        (personal) =>
          personal.ok
            ? Effect.succeed(
                decidePermission(
                  {
                    rules: [...deps.hubRules, ...personal.value, ...DEFAULT_RULES],
                    otherwise: { answer: 'pending' },
                    decidedBy: 'hub',
                  },
                  request,
                ),
              )
            : Effect.fail(
                new PermissionsFailed({ message: "the person's rules could not be read" }),
              ),
      ),
  }
}

export function assemble(deps: AssembleDeps): {
  readonly harness: (agent: Agent, journal: PromiseJournal) => Harness
  readonly model: (agent: Agent) => ModelPort
} {
  const lineageOptions = {
    port: deps.lineage,
    ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
  }
  const model = (agent: Agent) =>
    withPinnedMemory(deps.model(agent), async () => {
      const memory = await deps.store.memory(agent.id)
      return memory.ok ? memory.value : ''
    })

  return {
    model,
    harness(agent, journal) {
      const readJournal = (id: string): Promise<readonly Item[]> => journal.read(id)
      const own = toolsFromPromise(
        agentTools(agent, {
          store: deps.store,
          readJournal,
          notifier: deps.notifier,
          ...(deps.embeddings ? { embeddings: deps.embeddings } : {}),
        }),
      )
      const gate = (action: Action, resource: Resource, port: ToolsPort) =>
        toolsFor(deps.authorization, agent, action, resource, port)
      const itself = agentResource(agent)
      const ownTools = [gate('agent.tools', itself, own), gate('agent.tools', itself, askUserTools)]
      const space: Resource = { kind: 'person', id: agent.owner }
      const tools =
        agent.kind === 'thread'
          ? combineTools(...ownTools, ...deps.toolSources(agent))
          : combineTools(
              ...ownTools,
              gate('agent.create', space, lineageTools(lineageOptions)),
              ...deps.toolSources(agent),
            )
      const instructions = [deps.instructions, agent.instructions].filter(Boolean).join('\n\n')
      return createHarness({
        model: model(agent),
        tools,
        permissions: lineagePermissions({ ...lineageOptions, otherwise: rulesOf(deps, agent) }),
        journal,
        instructions,
        toolMode: agent.toolMode,
        freeText: 'direct',
        // One model call per call to `send`, so the hub acts between two of them.
        limits: { modelCalls: 1, ...(deps.waitMs === undefined ? {} : { waitMs: deps.waitMs }) },
      })
    },
  }
}
