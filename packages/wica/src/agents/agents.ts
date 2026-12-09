// The agents module assembled: the service Wica's API uses, over the runner, the notifier,
// lineage and the harness of each agent.

import type {
  Item,
  ModelPort,
  Part,
  PromiseJournal,
  ToolsPort,
} from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { LineageFailed, lineageFromPromise } from '@workers-intelligence-commons/lineage'
import { answerParts } from '@workers-intelligence-commons/question-tools'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { asPerson, type Authorization } from '../authz/port.ts'
import type { Quotas } from '../quotas/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { SyncLog } from '../sync/port.ts'
import { type AgentSkills, assemble } from './assemble.ts'
import { agentLineage } from './lineage.ts'
import { createNotifier } from './notifier.ts'
import {
  TRASH_DAYS,
  type Conversation,
  type AgentFailure,
  type ChannelTarget,
  type Agents,
  type AgentStore,
  type Embeddings,
  type EditedMessage,
  type HandedConversation,
  type NewAgent,
  type NotificationChannel,
  type Wake,
} from './port.ts'
import { budgetPath, createRunner, DEADLINE_TIMER, type LiveText, type Runner } from './runner.ts'
import { firing, plan } from './timers.ts'
import {
  backgroundOutcomeWake,
  deadlineWake,
  mcpWake,
  permissionDecision,
  personMessage,
  timerWake,
  webhookWake,
} from './wakes.ts'

export type AgentsDeps = {
  readonly store: AgentStore
  /** The journals of the conversations, on the sync streams' storage. */
  readonly journal: PromiseJournal
  /** The model of an agent, with its person's credential and the quotas around it. */
  readonly model: (agent: Conversation) => ModelPort
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: (agent: Conversation) => readonly ToolsPort[]
  /** The skills each agent may use; absent, agents have no skills. */
  readonly skills?: (agent: Conversation) => Promise<AgentSkills>
  readonly channels: readonly NotificationChannel[]
  readonly quotas: Pick<Quotas, 'takeWake' | 'setCap' | 'setWakeLimit'>
  /**
   * Decides whether a person may create an agent that spends for an organization, and which tools
   * each agent receives (ADR 0020).
   */
  readonly authorization: Authorization
  readonly wicaRules?: readonly PermissionRule[]
  readonly instructions?: string
  readonly embeddings?: Embeddings
  readonly live?: LiveText
  readonly streamOf: (conversationId: string) => string
  /** The streams' log, from which erasing a conversation removes its stream and its history. */
  readonly log: Pick<SyncLog, 'erase' | 'trim'>
  readonly now: () => Date
  /** A new unique identifier. */
  readonly newId: () => string
  /** A new secret that cannot be guessed, for webhook addresses. */
  readonly newToken: () => string
  /** Names this process when it claims an agent. */
  readonly holder: string
  /**
   * Keeps work going after a request answered, such as `waitUntil` on Cloudflare. Without it, the
   * work runs on as a promise nobody awaits.
   */
  readonly background?: (work: Promise<unknown>) => void
  /** Messages between agents one tree of sub-agents may send. */
  readonly lineageBudget?: number
  readonly waitMs?: number
  readonly maxDepth?: number
  readonly maxSteps?: number
}

/** SHA-256 of `text`, base64url. */
async function sha256(text: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  )
  return btoa(String.fromCharCode(...digest))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** A confirmation token is `<person>.<secret>`; the person's id may hold dots itself. */
function splitToken(token: string): [string, string] {
  const dot = token.lastIndexOf('.')
  return dot < 0 ? ['', ''] : [token.slice(0, dot), token.slice(dot + 1)]
}

/** How long a confirmation link counts against the daily limit, and can be given again. */
const CONFIRMATION_WINDOW_MS = 86_400_000
/** Confirmation emails a person can have Wica send in a day. */
const DAILY_CONFIRMATIONS = 5

const DAY_MS = 86_400_000
/** How long a conversation stays in the trash before Wica erases it. */
const TRASH_MS = TRASH_DAYS * DAY_MS
/** Conversations one tick erases from the trash at most; the next tick goes on. */
const PURGE_BATCH = 50

/** The earlier of two dates, either of which may be absent. */
const earlier = (a: Date | null, b: Date | null) =>
  a === null ? b : b === null ? a : a.getTime() <= b.getTime() ? a : b

/** The longest title Wica takes from a first message. */
const AUTO_TITLE_MAX = 60

/** The title a first message gives: its text on one line, cut at `AUTO_TITLE_MAX`. */
function titleOf(parts: readonly Part[]): string {
  const text = parts
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > AUTO_TITLE_MAX ? `${text.slice(0, AUTO_TITLE_MAX - 1)}…` : text
}

/** The identifier of the agent a conversation is given: one agent per conversation. */
const givenId = async (personId: string, conversationId: string) =>
  `agent-${(await sha256(`${personId}\n${conversationId}\ngiven`)).slice(0, 32)}`

export function createAgents(deps: AgentsDeps): Agents & {
  /** The runner, for the platform that drains queues itself, and for tests. */
  readonly drain: (agentId: string) => Promise<void>
} {
  const { store } = deps
  const background = deps.background ?? ((work: Promise<unknown>) => void work.catch(() => {}))
  const notifier = createNotifier({
    store,
    channels: deps.channels,
    now: deps.now,
    newId: deps.newId,
  })

  // Lineage hands inputs over while a sender's own turn runs, so they run in the background. The
  // runner it hands them to needs lineage itself, so it is reached once built.
  const late: { runner?: Runner } = {}
  const lineage = lineageFromPromise(
    agentLineage({
      store,
      deliver: async (agentId, input) => {
        const queued = await store.enqueue(agentId, input, deps.now())
        if (!queued.ok) throw new LineageFailed({ message: "Wica's storage failed" })
        if (late.runner) background(late.runner.drain(agentId))
      },
      interrupt: async (agentId) => late.runner?.stop(agentId),
      budget: deps.lineageBudget ?? 100,
      instructions: (parent) => parent.instructions,
    }),
  )
  const assembled = assemble({
    store,
    notifier,
    model: deps.model,
    toolSources: deps.toolSources,
    ...(deps.skills ? { skills: deps.skills } : {}),
    lineage,
    wicaRules: deps.wicaRules ?? [],
    authorization: deps.authorization,
    ...(deps.embeddings ? { embeddings: deps.embeddings } : {}),
    ...(deps.instructions === undefined ? {} : { instructions: deps.instructions }),
    ...(deps.waitMs === undefined ? {} : { waitMs: deps.waitMs }),
    ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
  })
  const runner = createRunner({
    store,
    journal: deps.journal,
    harness: assembled.harness,
    model: assembled.model,
    notifier,
    quotas: deps.quotas,
    streamOf: deps.streamOf,
    now: deps.now,
    holder: deps.holder,
    ...(deps.live ? { live: deps.live } : {}),
    ...(deps.maxSteps === undefined ? {} : { maxSteps: deps.maxSteps }),
  })
  late.runner = runner

  /** The conversation, if it is the person's. */
  async function owned(
    personId: string,
    conversationId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await store.conversation(conversationId)
    if (!found.ok) return found
    if (found.value === null) return fail({ _tag: 'UnknownConversation', conversationId })
    if (found.value.owner !== personId) return fail({ _tag: 'Forbidden', conversationId })
    return ok(found.value)
  }

  /**
   * The person's conversation out of the trash (ADR 0027): one in the trash waits to be restored
   * or erased, and nothing else changes it or copies it out.
   */
  async function live(
    personId: string,
    conversationId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await owned(personId, conversationId)
    if (found.ok && found.value.deletedAt !== null) return fail({ _tag: 'InTrash', conversationId })
    return found
  }

  /** The person's conversation that has an agent. */
  async function ownAgent(
    personId: string,
    conversationId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await owned(personId, conversationId)
    if (found.ok && found.value.agent === null) return fail({ _tag: 'NotAnAgent', conversationId })
    return found
  }

  /** Queues a wake-up and runs the conversation's queue in the background. */
  async function wakeAgent(agent: Conversation, value: Wake): Promise<Result<void, AgentFailure>> {
    if (agent.deletedAt !== null) return fail({ _tag: 'InTrash', conversationId: agent.id })
    if (agent.stopped) return fail({ _tag: 'AgentStopped', conversationId: agent.id })
    const queued = await store.enqueue(agent.id, value, deps.now())
    if (!queued.ok) return queued
    background(runner.drain(agent.id))
    return ok(undefined)
  }

  function newConversation(
    personId: string,
    request: NewAgent,
    agent: Conversation['agent'],
  ): Conversation {
    return {
      id: deps.newId(),
      owner: personId,
      organizationId: request.organizationId ?? null,
      agent,
      parentId: null,
      title: request.name,
      instructions: request.instructions ?? '',
      model: request.model ?? null,
      toolMode: request.toolMode ?? 'fixed',
      stopped: false,
      webhookToken: null,
      branchedFrom: null,
      createdAt: deps.now(),
      deletedAt: null,
    }
  }

  /** Refuses an organization the person may not create agents for. */
  async function mayPlace(
    personId: string,
    organizationId: string | null,
  ): Promise<Result<void, AgentFailure>> {
    if (organizationId === null) return ok(undefined)
    const allowed = await deps.authorization.may(asPerson(personId), 'agent.create', {
      kind: 'organization',
      id: organizationId,
    })
    if (!allowed.ok) return fail({ _tag: 'StorageUnavailable', cause: allowed.failure.cause })
    return allowed.value ? ok(undefined) : fail({ _tag: 'NotAMember', organizationId })
  }

  /** The conversation's journal, or the failure to read it. */
  async function journalOf(conversationId: string): Promise<Result<readonly Item[], AgentFailure>> {
    const items = await deps.journal.read(conversationId).catch((cause: unknown) => cause)
    return Array.isArray(items)
      ? ok(items as readonly Item[])
      : fail({ _tag: 'StorageUnavailable', cause: items })
  }

  /**
   * The journal of the agent given to a conversation (ADR 0023): the harness opens it with the
   * agent's instructions and tools, then a note says where it comes from, then come the items of
   * the conversation, after its own opening. Done again, such as after a request sent twice, it
   * keeps what is there.
   */
  async function openGivenAgent(
    agent: Conversation,
    source: Conversation,
    items: readonly Item[],
  ): Promise<Result<void, AgentFailure>> {
    const copied = items[0]?.kind === 'opened' ? items.slice(1) : items
    if (copied.length === 0) return ok(undefined)
    let present = await journalOf(agent.id)
    if (!present.ok) return present
    if (present.value.length === 0) {
      const harness = await assembled.harness(agent, deps.journal)
      const note = `This conversation goes on from the conversation "${source.title}", which had no agent. What was said there follows.`
      const events = harness.send(agent.id, {
        type: 'context',
        role: 'user',
        trust: 'owner',
        defer: true,
        parts: [{ type: 'text', text: note }],
        at: deps.now().toISOString(),
        key: `given:${source.id}`,
      })
      // A failure, such as another request that opened it first, shows in the journal read next.
      for await (const event of events) if (event.type === 'failed') break
      present = await journalOf(agent.id)
      if (!present.ok) return present
    }
    const opening = present.value.length
    if (opening >= 2 + copied.length) return ok(undefined)
    const last = present.value[1]
    if (opening !== 2 || present.value[0]?.kind !== 'opened' || last === undefined)
      return fail({ _tag: 'StorageUnavailable', cause: 'the agent could not open its journal' })
    const appended = await deps.journal
      .append(agent.id, last.id, copied)
      .then(() => null)
      .catch((cause: unknown) => cause)
    if (appended === null) return ok(undefined)
    const after = await journalOf(agent.id)
    if (after.ok && after.value.length >= 2 + copied.length) return ok(undefined)
    return fail({ _tag: 'StorageUnavailable', cause: appended })
  }

  /**
   * The identifier of the branch an edit makes: drawn from the client's identifier of the action
   * when it sends one, so that the edit sent again finds the branch it made.
   */
  async function branchId(personId: string, conversationId: string, edit: EditedMessage) {
    if (edit.actionId === undefined) return deps.newId()
    return `branch-${(await sha256(`${personId}\n${conversationId}\n${edit.actionId}`)).slice(0, 32)}`
  }

  /**
   * Copies `items` into the branch's journal once: a branch whose journal holds them already, from
   * an edit sent again, keeps it.
   */
  async function copyJournal(
    id: string,
    items: readonly Item[],
  ): Promise<Result<void, AgentFailure>> {
    if (items.length === 0) return ok(undefined)
    const copied = await deps.journal
      .append(id, null, items)
      .then(() => null)
      .catch((cause: unknown) => cause)
    if (copied === null) return ok(undefined)
    const present = await journalOf(id)
    if (present.ok && present.value.length >= items.length) return ok(undefined)
    return fail({ _tag: 'StorageUnavailable', cause: copied })
  }

  /** The conversation and the sub-agents under it, the conversation first. */
  async function treeOf(root: Conversation): Promise<Result<Conversation[], AgentFailure>> {
    const tree = [root]
    for (let i = 0; i < tree.length; i++) {
      const children = await store.childrenOf((tree[i] as Conversation).id)
      if (!children.ok) return children
      tree.push(...children.value)
    }
    return ok(tree)
  }

  /**
   * Erases the conversation and the sub-agents under it: their journals' streams first, then
   * their rows, timers and webhook addresses with their index entries, then the history of the
   * index stream, which still holds their titles. Each step erases what is left, so running again
   * after a failure finishes the erasure.
   */
  async function eraseTree(root: Conversation): Promise<Result<void, AgentFailure>> {
    const tree = await treeOf(root)
    if (!tree.ok) return tree
    for (const conversation of tree.value) {
      const erased = await deps.log.erase(deps.streamOf(conversation.id))
      if (!erased.ok) return fail({ _tag: 'StorageUnavailable', cause: erased.failure.cause })
    }
    const rows = await store.erase(tree.value.map((c) => c.id))
    if (!rows.ok) return rows
    const trimmed = await deps.log.trim(indexStream(root.owner), 0)
    return trimmed.ok
      ? ok(undefined)
      : fail({ _tag: 'StorageUnavailable', cause: trimmed.failure.cause })
  }

  /** Stops the work of the conversations, as they go in the trash. */
  function stopTree(tree: readonly Conversation[]) {
    for (const conversation of tree) background(runner.stop(conversation.id))
  }

  /** Puts the conversation and the sub-agents under it in the trash, and stops their work. */
  async function putInTrash(id: string): Promise<Result<Conversation, AgentFailure>> {
    const trashed = await store.trash(id, deps.now())
    if (!trashed.ok) return trashed
    const tree = await treeOf(trashed.value)
    if (tree.ok) stopTree(tree.value)
    return trashed
  }

  /** Takes the conversation out of the trash, with what went in with it, and runs what waited. */
  async function restoreTree(id: string): Promise<Result<Conversation, AgentFailure>> {
    const restored = await store.trash(id, null)
    if (!restored.ok) return restored
    // What waited in their queues while they were in the trash runs now.
    const tree = await treeOf(restored.value)
    if (tree.ok) for (const c of tree.value) background(runner.drain(c.id))
    return restored
  }

  /** Erases what has been in the trash for `TRASH_MS`; returns when the next one is due. */
  async function emptyTrash(): Promise<Result<Date | null, AgentFailure>> {
    const due = await store.trashedBefore(new Date(deps.now().getTime() - TRASH_MS), PURGE_BATCH)
    if (!due.ok) return due
    const erased = new Set<string>()
    for (const conversation of due.value) {
      // A sub-agent that went with its parent is already erased.
      if (erased.has(conversation.id)) continue
      const tree = await treeOf(conversation)
      if (!tree.ok) return tree
      for (const c of tree.value) erased.add(c.id)
      const done = await eraseTree(conversation)
      if (!done.ok) return done
    }
    const first = await store.firstTrashedAt()
    if (!first.ok) return first
    return ok(first.value === null ? null : new Date(first.value.getTime() + TRASH_MS))
  }

  /** Every conversation of the person, those in the trash included. */
  async function everything(personId: string): Promise<Result<Conversation[], AgentFailure>> {
    const found: Conversation[] = []
    for (const kind of ['agent', 'sub-agent', null] as const) {
      const some = await store.agentsOf(personId, kind)
      if (!some.ok) return some
      found.push(...some.value)
    }
    return ok(found)
  }

  async function fireTimers(): Promise<Result<void, AgentFailure>> {
    const now = deps.now()
    const due = await store.dueTimers(now, 100)
    if (!due.ok) return due
    for (const timer of due.value) {
      const fired = firing(timer, now)
      if (fired === null) continue
      const last = new Date(timer.nextAt.getTime() + fired.missed * (timer.everyMs ?? 0))
      const value =
        timer.id === DEADLINE_TIMER
          ? deadlineWake(timer.nextAt)
          : timerWake(timer, last, fired.missed)
      const result = await store.fireTimer(timer, fired.next, value, now)
      if (!result.ok) return result
    }
    return ok(undefined)
  }

  return {
    drain: runner.drain,

    async create(personId, request) {
      const placed = await mayPlace(personId, request.organizationId ?? null)
      if (!placed.ok) return placed
      return store.createConversation(newConversation(personId, request, 'agent'))
    },
    async list(personId) {
      const agents = await store.agentsOf(personId, 'agent')
      return agents.ok ? ok(agents.value.filter((a) => a.deletedAt === null)) : agents
    },
    get: owned,
    find: (agentId) => store.conversation(agentId),
    async children(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return store.childrenOf(agentId)
    },
    async rename(personId, agentId, title) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      return store.updateConversation(agentId, { title })
    },
    async setStopped(personId, agentId, stopped) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      const changed = await store.updateConversation(agentId, { stopped })
      if (changed.ok) {
        if (stopped) background(runner.stop(agentId))
        else background(runner.drain(agentId))
      }
      return changed
    },

    everything,

    async trashed(personId) {
      const all = await everything(personId)
      if (!all.ok) return all
      const byId = new Map(all.value.map((c) => [c.id, c]))
      // A sub-agent that went in with its parent is listed with it, not apart.
      const withParent = (c: Conversation) => {
        const parent = c.parentId === null ? undefined : byId.get(c.parentId)
        return parent?.deletedAt != null && parent.deletedAt.getTime() === c.deletedAt?.getTime()
      }
      return ok(
        all.value
          .filter((c) => c.deletedAt !== null && !withParent(c))
          .toSorted((a, b) => (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0)),
      )
    },
    async trash(personId, conversationId) {
      const conversation = await owned(personId, conversationId)
      if (!conversation.ok) return conversation
      if (conversation.value.deletedAt !== null) return conversation
      return putInTrash(conversationId)
    },
    async restore(personId, conversationId) {
      const conversation = await owned(personId, conversationId)
      if (!conversation.ok) return conversation
      if (conversation.value.deletedAt === null) return conversation
      // A sub-agent comes back with the agents above it that are in the trash, so that erasing
      // them later cannot take it away with them.
      const chain = [conversation.value]
      for (let c = conversation.value; c.parentId !== null;) {
        const parent = await store.conversation(c.parentId)
        if (!parent.ok) return parent
        if (parent.value === null || parent.value.deletedAt === null) break
        c = parent.value
        chain.unshift(c)
      }
      // From the top down: each one may bring back the ones below it that went in with it.
      let restored: Conversation | null = null
      for (const c of chain) {
        const current = await store.conversation(c.id)
        if (!current.ok) return current
        if (current.value === null || current.value.deletedAt === null) {
          restored = current.value
          continue
        }
        const back = await restoreTree(c.id)
        if (!back.ok) return back
        restored = back.value
      }
      return restored === null
        ? fail({ _tag: 'UnknownConversation', conversationId })
        : ok(restored)
    },
    async erase(personId, conversationId) {
      const conversation = await owned(personId, conversationId)
      if (!conversation.ok) return conversation
      if (conversation.value.deletedAt === null) return fail({ _tag: 'NotInTrash', conversationId })
      return eraseTree(conversation.value)
    },
    async eraseOwner(ownerId) {
      const all = await everything(ownerId)
      if (!all.ok) return all
      // Each one goes in the trash first, which stops its work and its timers, then goes. A
      // sub-agent whose parent is already gone goes on its own.
      const ids = new Set(all.value.map((c) => c.id))
      const roots = all.value.filter((c) => c.parentId === null || !ids.has(c.parentId))
      for (const conversation of roots) {
        if (conversation.deletedAt === null) {
          const trashed = await putInTrash(conversation.id)
          if (!trashed.ok) return trashed
        }
        const erased = await eraseTree(conversation)
        if (!erased.ok) return erased
      }
      const forgotten = await store.forgetPerson(ownerId)
      if (!forgotten.ok) return forgotten
      const index = await deps.log.erase(indexStream(ownerId))
      return index.ok
        ? ok(undefined)
        : fail({ _tag: 'StorageUnavailable', cause: index.failure.cause })
    },

    takeGuestConversations: (personId, guestOwner) => store.giveConversations(guestOwner, personId),
    async handOverGuestConversations(guestOwner) {
      const found = await store.agentsOf(guestOwner, null)
      if (!found.ok) return found
      const handed: HandedConversation[] = []
      for (const conversation of found.value) {
        const items = await journalOf(conversation.id)
        if (!items.ok) return items
        handed.push({ conversation, items: items.value })
      }
      return ok(handed)
    },
    async receiveGuestConversations(personId, handed) {
      for (const { conversation, items } of handed) {
        const present = await store.conversation(conversation.id)
        if (!present.ok) return present
        if (present.value === null) {
          const created = await store.createConversation({ ...conversation, owner: personId })
          if (!created.ok) return created
        } else if (present.value.owner !== personId)
          return fail({ _tag: 'Forbidden', conversationId: conversation.id })
        // A journal received before, from a hand-over that stopped half-way, stays.
        const copied = await copyJournal(conversation.id, items)
        if (!copied.ok) return copied
      }
      return ok(handed.length)
    },

    async startConversation(personId, title, organizationId = null) {
      const placed = await mayPlace(personId, organizationId)
      if (!placed.ok) return placed
      return store.createConversation(
        newConversation(personId, { name: title, organizationId }, null),
      )
    },
    searchConversations: (personId, query) => store.searchConversations(personId, query, 50),
    async giveAgent(personId, conversationId, request) {
      const source = await live(personId, conversationId)
      if (!source.ok) return source
      if (source.value.agent !== null) return fail({ _tag: 'HasAgent', conversationId })
      const id = await givenId(personId, conversationId)
      const existing = await store.conversation(id)
      if (!existing.ok) return existing
      if (existing.value !== null) return ok(existing.value)
      const organizationId =
        request.organizationId === undefined ? source.value.organizationId : request.organizationId
      const placed = await mayPlace(personId, organizationId)
      if (!placed.ok) return placed
      const agent: Conversation = {
        ...newConversation(
          personId,
          {
            ...request,
            organizationId,
            model: request.model === undefined ? source.value.model : request.model,
            toolMode: request.toolMode ?? source.value.toolMode,
          },
          'agent',
        ),
        id,
      }
      const items = await journalOf(conversationId)
      if (!items.ok) return items
      // The journal is written before the agent exists, so no one reads it half written.
      const opened = await openGivenAgent(agent, source.value, items.value)
      if (!opened.ok) return opened
      const created = await store.createConversation(agent)
      if (created.ok) return created
      // Another request may have created it first.
      const found = await store.conversation(id)
      return found.ok && found.value !== null ? ok(found.value) : created
    },
    async branch(personId, conversationId, edit) {
      const source = await live(personId, conversationId)
      if (!source.ok) return source
      const items = await journalOf(conversationId)
      if (!items.ok) return items
      const named = items.value.findIndex((item) => item.id === edit.itemId)
      // Regenerating names an item of the reply, which answers the person's last message before it.
      const at =
        edit.parts === undefined
          ? items.value.findLastIndex((item, i) => i <= named && item.kind === 'message')
          : named
      const original = named < 0 ? undefined : items.value[at]
      if (original?.kind !== 'message')
        return fail({ _tag: 'UnknownMessage', conversationId, itemId: edit.itemId })
      const parts = edit.parts ?? original.parts
      const id = await branchId(personId, conversationId, edit)
      const existing = await store.conversation(id)
      if (!existing.ok) return existing
      let branch = existing.value
      if (branch === null) {
        const placed = await mayPlace(personId, source.value.organizationId)
        if (!placed.ok) return placed
        // The journal is copied before the branch exists, so no one reads a branch half copied.
        const copied = await copyJournal(
          id,
          withoutInstructions(items.value.slice(0, at), source.value.instructions),
        )
        if (!copied.ok) return copied
        const created = await store.createConversation({
          ...source.value,
          id,
          // A branch has no agent (ADR 0023), so it runs without the agent's instructions.
          agent: null,
          instructions: '',
          parentId: null,
          stopped: false,
          webhookToken: null,
          branchedFrom: { conversationId, itemId: original.id },
          createdAt: deps.now(),
          deletedAt: null,
        })
        if (!created.ok) return created
        branch = created.value
      } else if (branch.owner !== personId) return fail({ _tag: 'Forbidden', conversationId: id })
      const woken = await wakeAgent(
        branch,
        personMessage([...parts], {
          reasoning: edit.reasoning,
          actionId: edit.actionId,
          model: edit.model,
        }),
      )
      return woken.ok ? ok(branch) : woken
    },

    async send(personId, agentId, parts, options) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      // A conversation started with no title takes it from its first message, before the message
      // goes in, so a failure leaves nothing sent.
      const title = agent.value.title === '' ? titleOf(parts) : ''
      if (title !== '') {
        const titled = await store.updateConversation(agentId, { title })
        if (!titled.ok) return titled
      }
      return wakeAgent(agent.value, personMessage([...parts], options))
    },
    async decide(personId, agentId, callId, decision) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, permissionDecision(callId, decision))
    },
    async answer(personId, agentId, callId, answer) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, {
        source: { kind: 'person' },
        input: { type: 'tool_outcome', callId, output: answerParts(answer) },
      })
    },
    async answerTool(personId, agentId, callId, answer) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, {
        source: { kind: 'person' },
        input: { type: 'tool_answer', callId, answer },
      })
    },
    async interrupt(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      background(runner.stop(agentId))
      return ok(undefined)
    },
    async resume(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, { source: { kind: 'person' }, input: { type: 'resume' } })
    },

    async setTimer(personId, agentId, request) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const planned = plan(request, deps.now())
      if ('error' in planned) return fail({ _tag: 'InvalidTimer', reason: planned.error })
      const timer = {
        id: `timer-${deps.newId()}`,
        agentId,
        setBy: 'person' as const,
        note: request.note,
        nextAt: planned.nextAt,
        everyMs: planned.everyMs,
      }
      const set = await store.setTimer(timer)
      return set.ok ? ok(timer) : set
    },
    async cancelTimer(personId, agentId, timerId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      return store.cancelTimer(agentId, timerId)
    },
    async timers(personId, agentId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      return store.timersOf(agentId)
    },

    async memory(personId, agentId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      return store.memory(agentId)
    },
    async setMemory(personId, agentId, text) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      return store.setMemory(agentId, text)
    },

    async newWebhook(personId, agentId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const token = deps.newToken()
      const changed = await store.updateConversation(agentId, { webhookToken: token })
      return changed.ok ? ok(token) : changed
    },
    async receiveWebhook(token, body, requestId) {
      const agent = await store.agentByWebhook(token)
      if (!agent.ok) return agent
      // The address of an agent in the trash waits with it, and answers as unknown meanwhile.
      if (agent.value === null || agent.value.deletedAt !== null) return ok(false)
      const woken = await wakeAgent(agent.value, webhookWake(body, requestId))
      return woken.ok ? ok(true) : woken
    },
    async mcpNotification(agentId, server, body, notificationId) {
      const agent = await store.conversation(agentId)
      if (!agent.ok) return agent
      if (agent.value === null)
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      return wakeAgent(agent.value, mcpWake(server, body, notificationId))
    },
    async backgroundOutcome(agentId, callId, output, isError) {
      const agent = await store.conversation(agentId)
      if (!agent.ok) return agent
      if (agent.value === null)
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      // An outcome reaches a stopped agent too: the call it ends was made before the stop.
      const queued = await store.enqueue(
        agentId,
        backgroundOutcomeWake(callId, [...output], isError),
        deps.now(),
      )
      if (!queued.ok) return queued
      background(runner.drain(agentId))
      return ok(undefined)
    },

    async setBudget(personId, agentId, cap) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const path = await budgetPath(store, agent.value)
      if (!path.ok) return path
      const set = await deps.quotas.setCap(path.value, cap)
      if (set.ok) return ok(undefined)
      return set.failure._tag === 'StorageUnavailable'
        ? fail(set.failure)
        : fail({ _tag: 'InvalidLimit', reason: set.failure._tag })
    },
    async setWakeLimit(personId, agentId, daily) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const path = await budgetPath(store, agent.value)
      if (!path.ok) return path
      const set = await deps.quotas.setWakeLimit(path.value, daily)
      if (set.ok) return ok(undefined)
      return set.failure._tag === 'StorageUnavailable'
        ? fail(set.failure)
        : fail({ _tag: 'InvalidLimit', reason: set.failure._tag })
    },

    notificationSettings: (personId) => store.notificationSettings(personId),
    notificationChannels: () => deps.channels.map((c) => c.channel),
    async setNotificationSettings(personId, settings, confirmLink) {
      const offered = new Set(deps.channels.map((c) => c.channel))
      const missing = settings.targets.find((target) => !offered.has(target.channel))
      if (missing) {
        return fail({
          _tag: 'NotOffered',
          reason: `This server sends no notification by ${missing.channel}.`,
        })
      }
      const before = await store.notificationSettings(personId)
      if (!before.ok) return before
      const known = new Map(
        before.value.targets.flatMap((t) =>
          t.channel === 'email' && t.confirmation ? [[t.address, t.confirmation] as const] : [],
        ),
      )
      // The links sent in the last day stay valid, so an address removed and given again waits
      // for the link it already received instead of receiving another.
      const dayAgo = deps.now().getTime() - CONFIRMATION_WINDOW_MS
      const sent = (before.value.confirmationsSent ?? []).filter(
        (s) => Date.parse(s.sentAt) > dayAgo,
      )
      const targets: ChannelTarget[] = []
      for (const target of settings.targets) {
        const confirming = deps.channels.find((c) => c.channel === target.channel)?.confirm
        if (target.channel !== 'email' || confirming === undefined) {
          targets.push(target)
          continue
        }
        // Whatever the request says, an address is confirmed only by the link sent to it.
        const given = { channel: target.channel, address: target.address, minimum: target.minimum }
        const confirmation = known.get(target.address)
        if (confirmation) {
          targets.push({ ...given, confirmation })
          continue
        }
        const recent = sent.findLast((s) => s.address === target.address)
        if (recent) {
          const { tokenHash, sentAt } = recent
          targets.push({ ...given, confirmation: { state: 'pending', tokenHash, sentAt } })
          continue
        }
        if (sent.length >= DAILY_CONFIRMATIONS)
          return fail({
            _tag: 'DailyLimitReached',
            reason: `Wica sends at most ${DAILY_CONFIRMATIONS} confirmation emails a day.`,
          })
        // The link goes out before the settings are kept, so a kept pending address had one.
        const token = deps.newToken()
        const delivered = await confirming(given, confirmLink(`${personId}.${token}`))
        if (!delivered.ok)
          return fail({
            _tag: 'NotOffered',
            reason: `Wica could not send the confirmation to ${target.address}.`,
          })
        const tokenHash = await sha256(token)
        const sentAt = deps.now().toISOString()
        sent.push({ address: target.address, tokenHash, sentAt })
        targets.push({ ...given, confirmation: { state: 'pending', tokenHash, sentAt } })
      }
      return store.setNotificationSettings(personId, {
        targets,
        quietHours: settings.quietHours,
        confirmationsSent: sent,
      })
    },
    async confirmTarget(personId, token) {
      const [owner, secret] = splitToken(token)
      if (owner !== personId || secret === '') return fail({ _tag: 'UnknownConfirmation' })
      const found = await store.notificationSettings(personId)
      if (!found.ok) return found
      const tokenHash = await sha256(secret)
      const waiting = found.value.targets.find(
        (t) =>
          t.channel === 'email' &&
          t.confirmation?.state === 'pending' &&
          t.confirmation.tokenHash === tokenHash,
      )
      if (waiting?.channel !== 'email') return fail({ _tag: 'UnknownConfirmation' })
      const at = deps.now().toISOString()
      const targets = found.value.targets.map((t) =>
        t === waiting ? { ...waiting, confirmation: { state: 'confirmed' as const, at } } : t,
      )
      const kept = await store.setNotificationSettings(personId, { ...found.value, targets })
      return kept.ok ? ok(waiting.address) : kept
    },
    permissionRules: (personId) => store.permissionRules(personId),
    setPermissionRules: (personId, rules) => store.setPermissionRules(personId, rules),

    async tick() {
      const fired = await fireTimers()
      if (!fired.ok) return fired
      const released = await notifier.releaseHeld()
      if (!released.ok) return released
      const waiting = await store.agentsWithQueue()
      if (!waiting.ok) return waiting
      for (const agentId of waiting.value) background(runner.drain(agentId))
      const trashDue = await emptyTrash()
      if (!trashDue.ok) return trashDue
      const timerDue = await store.nextTimerAt()
      if (!timerDue.ok) return timerDue
      return ok(earlier(timerDue.value, trashDue.value))
    },
  }
}

/**
 * A journal to copy into a branch, whose opening holds no longer the agent's instructions: the
 * harness sends the instructions of the opening with every request, and a branch has no agent
 * (ADR 0023). Wica's own instructions and the skills' stay, on either side of the agent's.
 */
function withoutInstructions(items: readonly Item[], agentInstructions: string): readonly Item[] {
  const [first, ...rest] = items
  if (first?.kind !== 'opened' || agentInstructions === '') return items
  const text = first.instructions
  const at = text.indexOf(agentInstructions)
  if (at < 0) return items
  const before = text.slice(0, at).replace(/\n\n$/, '')
  const after = text.slice(at + agentInstructions.length).replace(/^\n\n/, '')
  const instructions = [before, after].filter(Boolean).join('\n\n')
  return [{ ...first, instructions }, ...rest]
}
