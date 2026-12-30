// The skills of one agent (ADR 0004): those its person may use, closest first, with the tools that
// load them.

import { ToolFailed, type ToolsPort, toolsFromPromise } from '@workers-intelligence-commons/harness'
import { type Conversation, conversationResource } from '../agents/port.ts'
import { asAgent, type Authorization } from '../authz/port.ts'
import type { GrantStore } from '../grants/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { readAsAccepted, type Skill, type SkillStore, skillResource } from './port.ts'
import { closestSkills, conversationSkills, type SkillText } from './skills.ts'

/** The skills of an agent: their list for the instructions, and the tools that load them. */
type AgentSkills = { readonly instructions: string; readonly tools: ToolsPort }

const failingTools = (message: string): ToolsPort =>
  toolsFromPromise({
    list: () => Promise.reject(new ToolFailed({ message })),
    run: () => Promise.reject(new ToolFailed({ message })),
  })

/**
 * The skills an agent may use (ADR 0004): for each name, the one closest to its person among
 * those the authorization lets it use. When the storage fails, the tools fail to list, so the conversation opens later
 * with its skills rather than now without them.
 */
export function agentSkills(deps: {
  readonly store: SkillStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly authorization: Authorization
  readonly grants: Pick<GrantStore, 'accepted'>
  /** The skills that come with Wica, for an agent that may use Wica's own tools. */
  readonly own: readonly SkillText[]
}): (agent: Conversation) => Promise<AgentSkills> {
  const { store, authorization } = deps
  return async (agent) => {
    // A guest's conversation has no skills: the authorization lets it use none.
    const principal = asAgent(agent)
    const unavailable = {
      instructions: '',
      tools: failingTools("Wica's skills could not be read"),
    }
    const mayOwn = await authorization.may(principal, 'agent.tools', conversationResource(agent))
    if (!mayOwn.ok) return unavailable
    const viewer = await deps.orgs.viewer(agent.owner)
    if (!viewer.ok) return unavailable
    const visible = await store.visibleTo({
      personId: agent.owner,
      organizationIds: [...viewer.value.organizations.keys()],
    })
    if (!visible.ok) return unavailable
    const accepted = await deps.grants.accepted(principal.agentId)
    if (!accepted.ok) return unavailable
    const usable = []
    for (const skill of visible.value) {
      const allowed = await authorization.may(principal, 'skill.use', skillResource(skill))
      if (!allowed.ok) return unavailable
      const read = allowed.value ? readAsAccepted(skill, agent.owner, accepted.value) : null
      if (read !== null) usable.push(read.skill)
    }
    const kit = conversationSkills(
      closestSkills(usable, agent.owner),
      store,
      async (skill): Promise<Skill | null> => {
        const [allowed, texts] = await Promise.all([
          authorization.may(principal, 'skill.use', skillResource(skill)),
          deps.grants.accepted(principal.agentId),
        ])
        if (!allowed.ok || !texts.ok) throw new Error("Wica's rights could not be read")
        return allowed.value
          ? (readAsAccepted(skill, agent.owner, texts.value)?.skill ?? null)
          : null
      },
      agent.agent !== null && mayOwn.value ? deps.own : [],
    )
    return { instructions: kit.instructions, tools: kit.tools }
  }
}
