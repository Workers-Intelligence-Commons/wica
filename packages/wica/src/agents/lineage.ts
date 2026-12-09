// The SDK's lineage port over the agents' storage and queues: a sub-agent is an agent of kind
// `sub-agent` under its parent, and an input lineage hands a conversation waits in its queue.

import type { Input, InputBody } from '@workers-intelligence-commons/harness'
import { LineageFailed, type PromiseLineage } from '@workers-intelligence-commons/lineage'
import { delegate } from '../authz/port.ts'
import type { Result } from '../result.ts'
import type { Conversation, AgentStore, Wake } from './port.ts'

export type LineageDeps = {
  readonly store: AgentStore
  /**
   * Queues a wake-up, and runs the agent's queue later, never inside the caller's own turn.
   * Rejects when the wake-up could not be queued.
   */
  readonly deliver: (agentId: string, wake: Wake) => Promise<void>
  /** Interrupts what the agent is doing. */
  readonly interrupt: (agentId: string) => Promise<void>
  /** Messages between agents one tree may send. */
  readonly budget: number
  /** Instructions of a sub-agent, after its parent's task. */
  readonly instructions: (parent: Conversation) => string
}

/** The identifier lineage gives the child a `create_child` call creates, by default. */
export const childIdOf = (parent: string, callId: string) => `${parent}/${callId}`

async function value<A>(result: Promise<Result<A, { readonly _tag: string }>>): Promise<A> {
  const r = await result
  if (!r.ok) throw new LineageFailed({ message: `Wica's storage failed: ${r.failure._tag}` })
  return r.value
}

async function known(store: AgentStore, id: string): Promise<Conversation> {
  const agent = await value(store.conversation(id))
  if (agent === null) throw new LineageFailed({ message: `there is no conversation ${id}` })
  return agent
}

/** The wake-up of an input lineage hands over: a message from an agent, or the end of a call. */
function wakeOf(input: Input): Wake {
  const { at: _at, key, opening: _opening, ...body } = input
  return {
    source:
      input.type === 'agent_message'
        ? { kind: 'agent', agentId: input.agent }
        : input.type === 'tool_outcome'
          ? { kind: 'background', callId: input.callId }
          : { kind: 'wica' },
    input: body as InputBody,
    ...(key === undefined ? {} : { key }),
  }
}

export function agentLineage(deps: LineageDeps): PromiseLineage {
  const { store } = deps
  return {
    async create({ id, parent, name, at }) {
      const existing = await value(store.conversation(id))
      if (existing !== null) return
      const parentAgent = await known(store, parent)
      await value(
        store.createConversation({
          id,
          owner: parentAgent.owner,
          organizationId: parentAgent.organizationId,
          agent: 'sub-agent',
          parentId: parent,
          title: name,
          instructions: deps.instructions(parentAgent),
          model: parentAgent.model,
          toolMode: parentAgent.toolMode,
          stopped: false,
          webhookToken: null,
          rewrites: 0,
          // A sub-agent gets what its parent has, never more (ADR 0040).
          grants: delegate(parentAgent, parentAgent.grants),
          rules: parentAgent.rules,
          toolsChanged: false,
          createdAt: new Date(at),
          deletedAt: null,
        }),
      )
    },
    async parentOf(id) {
      const agent = await value(store.conversation(id))
      return agent?.parentId ?? null
    },
    async childrenOf(id) {
      return (await value(store.childrenOf(id))).map((a) => a.id)
    },
    async deliver(id, input) {
      await deps.deliver(id, wakeOf(input))
      // A sub-agent ends with its task: once the outcome of the call that created it reaches its
      // parent, it takes no more input.
      if (input.type === 'tool_outcome') {
        const child = await value(store.conversation(childIdOf(id, input.callId)))
        if (child?.agent === 'sub-agent' && child.parentId === id && !child.stopped) {
          await value(store.updateConversation(child.id, { stopped: true }))
        }
      }
    },
    async stop(id) {
      await value(store.updateConversation(id, { stopped: true }))
      await deps.interrupt(id)
    },
    async budgetLeft(tree) {
      return Math.max(0, deps.budget - (await value(store.lineageSpent(tree))))
    },
    spend: (tree, key) => value(store.spendLineage(tree, key, deps.budget)),
    openQuestion: (question) => value(store.openQuestion(question)),
    closeQuestion: (asker, callId) => value(store.closeQuestion(asker, callId)),
    questionsOf: (id) => value(store.questionsOf(id)),
    resultOf: (id, callId) => value(store.lineageResult(id, callId)),
    keepResult: (id, callId, result) => value(store.keepLineageResult(id, callId, result)),
  }
}
