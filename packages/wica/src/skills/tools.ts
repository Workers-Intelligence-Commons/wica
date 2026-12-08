// The skills of one agent (ADR 0004): those its person may use, closest first, with the tools that
// load them and the tool that saves a new one.

import {
  combineTools,
  ToolFailed,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import type { Conversation } from '../agents/port.ts'
import { type Action, asAgent, type Authorization, type Resource } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { type SkillStore, skillResource } from './port.ts'
import { closestSkills, conversationSkills, createSkillTool } from './skills.ts'

/** The skills of an agent: their list for the instructions, and the tools that load them. */
type AgentSkills = { readonly instructions: string; readonly tools: ToolsPort }

const failingTools = (message: string): ToolsPort =>
  toolsFromPromise({
    list: () => Promise.reject(new ToolFailed({ message })),
    run: () => Promise.reject(new ToolFailed({ message })),
  })

/**
 * The skills an agent may use (ADR 0004): for each name, the one closest to its person among
 * those the authorization lets it use, and `create_skill`, which saves one after the person
 * approves it. When the storage fails, the tools fail to list, so the conversation opens later
 * with its skills rather than now without them.
 */
export function agentSkills(deps: {
  readonly store: SkillStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly authorization: Authorization
  /** `tools`, listed and run only while the agent may do `action` on `resource`. */
  readonly gate: (
    agent: Conversation,
    action: Action,
    resource: Resource,
    tools: ToolsPort,
  ) => ToolsPort
  readonly now: () => Date
  readonly newId: () => string
}): (agent: Conversation) => Promise<AgentSkills> {
  const { store, authorization } = deps
  return async (agent) => {
    const principal = asAgent(agent)
    // A guest's conversation has no skills.
    if (principal.kind === 'guest') return { instructions: '', tools: combineTools() }
    const unavailable = {
      instructions: '',
      tools: failingTools("Wica's skills could not be read"),
    }
    const viewer = await deps.orgs.viewer(agent.owner)
    if (!viewer.ok) return unavailable
    const visible = await store.visibleTo({
      personId: agent.owner,
      organizationIds: [...viewer.value.organizations.keys()],
    })
    if (!visible.ok) return unavailable
    const usable = []
    for (const skill of visible.value) {
      const allowed = await authorization.may(principal, 'skill.use', skillResource(skill))
      if (!allowed.ok) return unavailable
      if (allowed.value) usable.push(skill)
    }
    const kit = conversationSkills(closestSkills(usable, agent.owner), store, async (skill) => {
      const allowed = await authorization.may(principal, 'skill.use', skillResource(skill))
      if (!allowed.ok) throw new Error("Wica's rights could not be read")
      return allowed.value
    })
    const create = deps.gate(
      agent,
      'skill.manage',
      { kind: 'person', id: agent.owner },
      toolsFromPromise(
        createSkillTool({ store, personId: agent.owner, now: deps.now, newId: deps.newId }),
      ),
    )
    return { instructions: kit.instructions, tools: combineTools(kit.tools, create) }
  }
}
