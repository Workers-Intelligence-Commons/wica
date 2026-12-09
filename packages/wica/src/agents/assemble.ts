// The harness of one agent: its model with the pinned memory, its tools (Wica's own, lineage,
// and the sources the composition gives, such as the Machines MCP and Connectors), the
// permissions of Wica's rules and of its person, and the journal on the sync streams' storage.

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
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { LOAD_SKILL_TOOL } from '@workers-intelligence-commons/harness/skills'
import {
  LINEAGE_META,
  type LineagePort,
  lineagePermissions,
  lineageTools,
} from '@workers-intelligence-commons/lineage'
import { ASK_USER_TOOL, askUserTools } from '@workers-intelligence-commons/question-tools'
import { Effect } from 'effect'
import {
  type Action,
  asAgent,
  type Authorization,
  cascade,
  type Resource,
  type RuleStore,
} from '../authz/port.ts'
import { ownerKey } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import { withPinnedMemory } from './compaction.ts'
import type { Notifier } from './notifier.ts'
import {
  type AgentStore,
  type Conversation,
  conversationResource,
  type Embeddings,
} from './port.ts'
import { AGENT_TOOL_META, agentTools } from './tools.ts'

export type AssembleDeps = {
  readonly store: AgentStore
  readonly notifier: Notifier
  readonly embeddings?: Embeddings
  /** The model an agent calls, with its person's credential and the quotas already around it. */
  readonly model: (agent: Conversation) => ModelPort
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: (agent: Conversation) => readonly ToolsPort[]
  /**
   * The skills an agent may use, read before each step: their list joins the instructions when
   * the conversation opens, and their tools join the agent's. Absent, agents have no skills.
   */
  readonly skills?: (agent: Conversation) => Promise<AgentSkills>
  readonly lineage: LineagePort
  /** Rules of Wica, the widest level of the cascade. */
  readonly wicaRules: readonly PermissionRule[]
  /**
   * The rules of the instance and of each organization (ADR 0040); absent, those levels have
   * none.
   */
  readonly rules?: Pick<RuleStore, 'rules'>
  /** Instructions of Wica, before the agent's own. */
  readonly instructions?: string
  /** How long a call waits for a permission or an awaited outcome before it fails. */
  readonly waitMs?: number
  /** How deep a tree of sub-agents grows; no limit when absent. */
  readonly maxDepth?: number
  /**
   * Decides which of its own tools and lineage an agent receives. The sources of `toolSources`
   * come already gated.
   */
  readonly authorization: Authorization
}

/** The skills of an agent: their list for the instructions, and the tools that load them. */
export type AgentSkills = { readonly instructions: string; readonly tools: ToolsPort }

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
      : Effect.fail(new ToolFailed({ message: "Wica's rights could not be read" })),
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
  authorization: Authorization,
  agent: Conversation,
  action: Action,
  resource: Resource,
  tools: ToolsPort,
): ToolsPort {
  return gatedTools(tools, () => authorization.may(asAgent(agent), action, resource))
}

/**
 * Rules after the person's: Wica's own tools, lineage and loading a skill pass; anything else, such
 * as saving a skill, waits for the person.
 */
const DEFAULT_RULES: readonly PermissionRule[] = [
  { name: 'wica-agent-tools', meta: AGENT_TOOL_META, answer: 'allow' },
  { name: 'lineage-tools', meta: LINEAGE_META, answer: 'allow' },
  { name: 'ask-user', tool: ASK_USER_TOOL, answer: 'allow' },
  // Loading a skill only reads instructions the person may already use.
  { name: 'load-skill', tool: LOAD_SKILL_TOOL, answer: 'allow' },
]

/**
 * Answers by the cascade of rules (ADR 0040): Wica's, the instance's, the organization the
 * conversation spends for, the person's, then the agent's own. Each level can only be stricter;
 * when none answers, the defaults do; otherwise the person decides.
 */
export function rulesOf(
  deps: Pick<AssembleDeps, 'store' | 'wicaRules' | 'rules'>,
  agent: Pick<Conversation, 'owner' | 'organizationId' | 'rules'>,
): PermissionsPort {
  const levels = async () => {
    const none = { ok: true, value: [] } as const
    const [instance, organization, personal] = await Promise.all([
      deps.rules ? deps.rules.rules(ownerKey({ kind: 'instance' })) : none,
      deps.rules && agent.organizationId !== null
        ? deps.rules.rules(ownerKey({ kind: 'organization', organizationId: agent.organizationId }))
        : none,
      deps.store.permissionRules(agent.owner),
    ])
    if (!instance.ok || !organization.ok || !personal.ok) return null
    return [deps.wicaRules, instance.value, organization.value, personal.value, agent.rules]
  }
  return {
    check: (request) =>
      Effect.flatMap(Effect.promise(levels), (read) =>
        read === null
          ? Effect.fail(new PermissionsFailed({ message: 'the rules could not be read' }))
          : Effect.succeed(
              cascade(read, request, DEFAULT_RULES, { answer: 'pending', decidedBy: 'wica' }),
            ),
      ),
  }
}

export function assemble(deps: AssembleDeps): {
  readonly harness: (agent: Conversation, journal: PromiseJournal) => Promise<Harness>
  readonly model: (agent: Conversation) => ModelPort
} {
  const lineageOptions = {
    port: deps.lineage,
    ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
  }
  const model = (agent: Conversation) =>
    withPinnedMemory(deps.model(agent), async () => {
      const memory = await deps.store.memory(agent.id)
      return memory.ok ? memory.value : ''
    })

  return {
    model,
    async harness(agent, journal) {
      const skills = deps.skills ? await deps.skills(agent) : undefined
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
      const itself = conversationResource(agent)
      const ownTools = [gate('agent.tools', itself, own), gate('agent.tools', itself, askUserTools)]
      const space: Resource = { kind: 'person', id: agent.owner }
      const tools =
        agent.agent === null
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
        ...(skills ? { skills: { instructions: skills.instructions, tools: skills.tools } } : {}),
        toolMode: agent.toolMode,
        freeText: 'direct',
        // One model call per call to `send`, so Wica acts between two of them.
        limits: { modelCalls: 1, ...(deps.waitMs === undefined ? {} : { waitMs: deps.waitMs }) },
      })
    },
  }
}
