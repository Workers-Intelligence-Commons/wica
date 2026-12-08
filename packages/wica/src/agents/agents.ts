// The agents module assembled: the service Wica's API uses, over the runner, the notifier,
// lineage and the harness of each agent.

import type { ModelPort, PromiseJournal, ToolsPort } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { LineageFailed, lineageFromPromise } from '@workers-intelligence-commons/lineage'
import { answerParts } from '@workers-intelligence-commons/question-tools'
import { asPerson, type Authorization } from '../authz/port.ts'
import type { Quotas } from '../quotas/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type AgentSkills, assemble } from './assemble.ts'
import { agentLineage } from './lineage.ts'
import { createNotifier } from './notifier.ts'
import type {
  Agent,
  AgentFailure,
  ChannelTarget,
  Agents,
  AgentStore,
  Embeddings,
  NewAgent,
  NotificationChannel,
  Wake,
} from './port.ts'
import { budgetPath, createRunner, DEADLINE_TIMER, type LiveText, type Runner } from './runner.ts'
import { firing, plan } from './timers.ts'
import { transcript } from './tools.ts'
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
  readonly model: (agent: Agent) => ModelPort
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: (agent: Agent) => readonly ToolsPort[]
  /** The skills each agent may use; absent, agents have no skills. */
  readonly skills?: (agent: Agent) => Promise<AgentSkills>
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

const storage = <A>(
  result: Result<A, { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }>,
) => result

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

  /** The agent, if it is the person's. */
  async function owned(personId: string, agentId: string): Promise<Result<Agent, AgentFailure>> {
    const found = await store.agent(agentId)
    if (!found.ok) return found
    if (found.value === null) return fail({ _tag: 'UnknownAgent', agentId })
    if (found.value.owner !== personId) return fail({ _tag: 'Forbidden', agentId })
    return ok(found.value)
  }

  /** The person's agent that is not a loose thread. */
  async function ownAgent(personId: string, agentId: string): Promise<Result<Agent, AgentFailure>> {
    const found = await owned(personId, agentId)
    if (found.ok && found.value.kind === 'thread') return fail({ _tag: 'NotAnAgent', agentId })
    return found
  }

  /** Queues a wake-up and runs the agent's queue in the background. */
  async function wakeAgent(agent: Agent, value: Wake): Promise<Result<void, AgentFailure>> {
    if (agent.stopped) return fail({ _tag: 'AgentStopped', agentId: agent.id })
    const queued = await store.enqueue(agent.id, value, deps.now())
    if (!queued.ok) return queued
    background(runner.drain(agent.id))
    return ok(undefined)
  }

  function newAgent(personId: string, request: NewAgent, kind: Agent['kind']): Agent {
    return {
      id: deps.newId(),
      owner: personId,
      organizationId: request.organizationId ?? null,
      kind,
      parentId: null,
      name: request.name,
      instructions: request.instructions ?? '',
      model: request.model ?? null,
      toolMode: request.toolMode ?? 'fixed',
      stopped: false,
      webhookToken: null,
      promotedTo: null,
      createdAt: deps.now(),
    }
  }

  /** Refuses an organization the person may not create agents for. */
  async function mayPlace(
    personId: string,
    request: NewAgent,
  ): Promise<Result<void, AgentFailure>> {
    const organizationId = request.organizationId ?? null
    if (organizationId === null) return ok(undefined)
    const allowed = await deps.authorization.may(asPerson(personId), 'agent.create', {
      kind: 'organization',
      id: organizationId,
    })
    if (!allowed.ok) return fail({ _tag: 'StorageUnavailable', cause: allowed.failure.cause })
    return allowed.value ? ok(undefined) : fail({ _tag: 'NotAMember', organizationId })
  }

  /** Opens the agent's conversation with the thread's transcript, once whatever the retries. */
  async function openFromThread(
    agent: Agent,
    threadId: string,
    items: Parameters<typeof transcript>[0],
  ): Promise<Result<void, AgentFailure>> {
    const text = transcript(items)
    if (text === '') return ok(undefined)
    // The thread opens the agent's conversation, waiting for the next model call.
    return wakeAgent(agent, {
      source: { kind: 'wica' },
      input: {
        type: 'context',
        role: 'user',
        trust: 'owner',
        defer: true,
        parts: [{ type: 'text', text: `This conversation starts from a loose thread:\n\n${text}` }],
      },
      key: `thread:${threadId}`,
    })
  }

  /**
   * The refusal of a thread promoted already, once its transcript is queued again for the agent:
   * a promotion whose transcript failed to queue gets it there when sent again. The key makes the
   * transcript reach the agent once.
   */
  async function alreadyPromoted(
    threadId: string,
    promotedTo: string,
  ): Promise<Result<never, AgentFailure>> {
    const refusal = fail({ _tag: 'AlreadyPromoted', agentId: threadId, promotedTo } as const)
    const agent = await store.agent(promotedTo)
    if (!agent.ok) return agent
    if (agent.value === null || agent.value.stopped) return refusal
    const items = await deps.journal.read(threadId).catch((cause: unknown) => cause)
    if (!Array.isArray(items)) return fail({ _tag: 'StorageUnavailable', cause: items })
    const opened = await openFromThread(agent.value, threadId, items)
    return opened.ok ? refusal : opened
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
      const placed = await mayPlace(personId, request)
      if (!placed.ok) return placed
      return store.createAgent(newAgent(personId, request, 'agent'))
    },
    list: (personId) => store.agentsOf(personId, 'agent'),
    get: owned,
    find: (agentId) => store.agent(agentId),
    async children(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return store.childrenOf(agentId)
    },
    async rename(personId, agentId, name) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return store.updateAgent(agentId, { name })
    },
    async setStopped(personId, agentId, stopped) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      const changed = await store.updateAgent(agentId, { stopped })
      if (changed.ok) {
        if (stopped) background(runner.stop(agentId))
        else background(runner.drain(agentId))
      }
      return changed
    },

    async everything(personId) {
      const found: Agent[] = []
      for (const kind of ['agent', 'sub-agent', 'thread'] as const) {
        const some = await store.agentsOf(personId, kind)
        if (!some.ok) return some
        found.push(...some.value)
      }
      return ok(found)
    },

    takeGuestThreads: (personId, guestOwner) => store.giveThreads(guestOwner, personId),

    startThread: (personId, title) =>
      store.createAgent(newAgent(personId, { name: title }, 'thread')),
    searchThreads: (personId, query) => store.searchThreads(personId, query, 50),
    async promoteThread(personId, threadId, request) {
      const thread = await owned(personId, threadId)
      if (!thread.ok) return thread
      if (thread.value.kind !== 'thread') return fail({ _tag: 'NotAnAgent', agentId: threadId })
      const { promotedTo } = thread.value
      if (promotedTo !== null) return alreadyPromoted(threadId, promotedTo)
      const placed = await mayPlace(personId, request)
      if (!placed.ok) return placed
      const items = await deps.journal.read(threadId).catch((cause: unknown) => cause)
      if (!Array.isArray(items)) return fail({ _tag: 'StorageUnavailable', cause: items })
      const agent = newAgent(personId, request, 'agent')
      // The thread is marked first and only once, so a promotion sent twice makes one agent.
      const claimed = await store.claimPromotion(threadId, agent.id)
      if (!claimed.ok) return claimed
      if (!claimed.value) {
        const now = await store.agent(threadId)
        if (!now.ok) return now
        return alreadyPromoted(threadId, now.value?.promotedTo ?? '')
      }
      const created = await store.createAgent(agent)
      if (!created.ok) {
        await store.updateAgent(threadId, { promotedTo: null })
        return created
      }
      // A failure here leaves the agent made; promoting again sends the transcript again.
      const opened = await openFromThread(created.value, threadId, items)
      if (!opened.ok) return opened
      return ok(created.value)
    },

    async send(personId, agentId, parts, reasoning, actionId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, personMessage([...parts], reasoning, actionId))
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
      const changed = await store.updateAgent(agentId, { webhookToken: token })
      return changed.ok ? ok(token) : changed
    },
    async receiveWebhook(token, body, requestId) {
      const agent = await store.agentByWebhook(token)
      if (!agent.ok) return agent
      if (agent.value === null) return ok(false)
      const woken = await wakeAgent(agent.value, webhookWake(body, requestId))
      return woken.ok ? ok(true) : woken
    },
    async mcpNotification(agentId, server, body, notificationId) {
      const agent = await store.agent(agentId)
      if (!agent.ok) return agent
      if (agent.value === null) return fail({ _tag: 'UnknownAgent', agentId })
      return wakeAgent(agent.value, mcpWake(server, body, notificationId))
    },
    async backgroundOutcome(agentId, callId, output, isError) {
      const agent = await store.agent(agentId)
      if (!agent.ok) return agent
      if (agent.value === null) return fail({ _tag: 'UnknownAgent', agentId })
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
      return storage(await store.nextTimerAt())
    },
  }
}
