// The agents module assembled: the service Wica's API uses, over the runner, the notifier,
// lineage and the harness of each agent.

import {
  type Item,
  JournalFailed,
  type Meta,
  type ModelPort,
  type Part,
  type PromiseJournal,
  replay,
  type ToolsPort,
} from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { LineageFailed, lineageFromPromise } from '@workers-intelligence-commons/lineage'
import { answerParts } from '@workers-intelligence-commons/question-tools'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { calledTool } from '@workers-intelligence-commons/wica-client/api'
import {
  alwaysAllows,
  asPerson,
  type Authorization,
  delegate,
  EVERY_GRANT,
  type Grants,
  type RuleStore,
  lists,
} from '../authz/port.ts'
import type { Quotas } from '../quotas/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { SyncLog } from '../sync/port.ts'
import { type AgentServices, type AgentSkills, assemble, spares } from './assemble.ts'
import { agentLineage } from './lineage.ts'
import { createNotifier } from './notifier.ts'
import {
  type Maker,
  TRASH_DAYS,
  conversationResource,
  currentJournal,
  journalsOf,
  type Conversation,
  type AgentFailure,
  type ChannelTarget,
  type Agents,
  type AgentStore,
  type Embeddings,
  type HandedConversation,
  type NewAgent,
  type NotificationChannel,
  type Wake,
} from './port.ts'
import { OPENING_NOTE, REWRITE_META, type RewriteNote, ranNote } from './rewrite.ts'
import { type KnownTo, sightOver } from './shown.ts'
import { Known } from '../secrets/port.ts'
import { type Budget, type Limits, rulesOfProgram, withinMaker } from './starting.ts'
import { budgetPath, createRunner, DEADLINE_TIMER, type LiveText, type Runner } from './runner.ts'
import { pendingCall } from '../services/port.ts'
import { firing, plan } from './timers.ts'
import {
  backgroundOutcomeWake,
  deadlineWake,
  mcpWake,
  pageWake,
  permissionDecision,
  isSent,
  messageWake,
  sentAgain,
  sourceOf,
  timerWake,
  trustOf,
  WAKE_META,
  webhookWake,
} from './wakes.ts'

/** The identifiers of the calls `items` make. */
const callsIn = (items: readonly Item[]): string[] =>
  items.flatMap((item) => (item.kind === 'tool_call' ? [item.callId] : []))

/** A list of resources without repeats; `null` stays every resource of the kind. */
const unique = (list: readonly string[] | null) => (list === null ? null : [...new Set(list)])

export type AgentsDeps = {
  readonly store: AgentStore
  /**
   * The journals of the conversations, on the sync streams' storage, each under its own
   * identifier (`currentJournal`): Wica gives the harness each conversation's current one.
   */
  readonly journal: PromiseJournal
  /** The model of an agent, with its person's credential and the quotas around it. */
  readonly model: (agent: Conversation) => ModelPort
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: (agent: Conversation) => readonly ToolsPort[]
  /** The skills each agent may use; absent, agents have no skills. */
  readonly skills?: (agent: Conversation) => Promise<AgentSkills>
  /** The services of Wica as each agent's tools (ADR 0056); absent, agents reach none. */
  readonly services?: AgentServices
  readonly channels: readonly NotificationChannel[]
  readonly quotas: Pick<Quotas, 'takeWake' | 'setCap' | 'setWakeLimit' | 'ownLimits'>
  /**
   * Decides whether a person may create an agent that spends for an organization, and which tools
   * each agent receives (ADR 0020).
   */
  readonly authorization: Authorization
  readonly wicaRules?: readonly PermissionRule[]
  /** The rules of the instance and of each organization, in the cascade (ADR 0040). */
  readonly rules?: Pick<RuleStore, 'rules'>
  readonly instructions?: string
  readonly embeddings?: Embeddings
  readonly live?: LiveText
  /**
   * The values of the secrets a person may use, which the note of a rewrite hides from the calls
   * it lists (ADR 0060); absent, Wica stores no secret to hide.
   */
  readonly knownTo?: KnownTo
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
  /** How often, in milliseconds, a running turn looks for a stop another process stored. */
  readonly stopWatchMs?: number
}

/** SHA-256 of `text`, base64url. */
/** A journal of `base`, or the failure to read it. */
async function readOf(
  base: PromiseJournal,
  id: string,
): Promise<Result<readonly Item[], AgentFailure>> {
  const items = await base.read(id).catch((cause: unknown) => cause)
  return Array.isArray(items)
    ? ok(items as readonly Item[])
    : fail({ _tag: 'StorageUnavailable', cause: items })
}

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

/** How long timers that wait go unlooked at: a person may be allowed to talk again at any moment. */
const WAITING_AGAIN_MS = 60_000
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

/** Whether `items` hold the message of the action `actionId`, as its wake-up marks it. */
const sentBy = (items: readonly Item[], actionId: string) =>
  items.some(
    (item) =>
      isSent(item) &&
      (item.meta?.[WAKE_META] as { actionId?: unknown } | undefined)?.actionId === actionId,
  )

/** Two names of agents are the same without regard to letter case or surrounding spaces. */
const nameKey = (name: string) => name.trim().toLowerCase()

/**
 * The journals of `base` as the harness of each conversation reads them: under a conversation's
 * identifier, its current journal (ADR 0033). An identifier no conversation has names a journal
 * of its own, such as that of an agent being given a conversation, written before it exists.
 */
export function currentJournals(
  base: PromiseJournal,
  store: Pick<AgentStore, 'conversation'>,
): PromiseJournal {
  const current = async (id: string) => {
    const found = await store.conversation(id)
    if (!found.ok)
      throw new JournalFailed({ message: `could not find the journal of ${id}: storage failed` })
    return found.value === null ? id : currentJournal(found.value)
  }
  return {
    read: async (id) => base.read(await current(id)),
    append: async (id, expectedLast, items) => base.append(await current(id), expectedLast, items),
    setMeta: async (id, itemId, meta) => base.setMeta(await current(id), itemId, meta),
  }
}

/**
 * The journal `journal` of `base` under the conversation `conversationId`, whose harness writes
 * there, with `meta` on the context items it writes.
 */
function journalAt(
  base: PromiseJournal,
  conversationId: string,
  journal: string,
  meta?: Meta,
): PromiseJournal {
  const at = (id: string) => (id === conversationId ? journal : id)
  const marked = (items: readonly Item[]): readonly Item[] =>
    meta === undefined
      ? items
      : items.map((item) =>
          item.kind === 'context' ? ({ ...item, meta: { ...item.meta, ...meta } } as Item) : item,
        )
  return {
    read: (id) => base.read(at(id)),
    append: (id, expectedLast, items) => base.append(at(id), expectedLast, marked(items)),
    setMeta: (id, itemId, value) => base.setMeta(at(id), itemId, value),
  }
}

/** Whether two grants give the same identifiers of each kind, in any order. */
function sameGrants(a: Grants, b: Grants): boolean {
  if (JSON.stringify(a.temporary ?? []) !== JSON.stringify(b.temporary ?? [])) return false
  return (['connector', 'machine', 'skill', 'model'] as const).every((kind) => {
    const x = a[kind]
    const y = b[kind]
    if (x === null || y === null) return x === y
    return x.length === y.length && x.every((id) => y.includes(id))
  })
}

export function createAgents(deps: AgentsDeps): Agents & {
  /** The runner, for the platform that drains queues itself, and for tests. */
  readonly drain: (agentId: string) => Promise<void>
} {
  const { store } = deps
  /** Each conversation's current journal, under the conversation's identifier. */
  const journal = currentJournals(deps.journal, store)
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
      // Only an agent's parent interrupts it through its lineage.
      interrupt: async (agentId) => {
        const found = await store.conversation(agentId)
        const parent = found.ok ? found.value?.parentId : null
        await late.runner?.stop(
          agentId,
          parent ? { kind: 'agent', agentId: parent } : { kind: 'person' },
        )
      },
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
    ...(deps.services ? { services: deps.services } : {}),
    lineage,
    wicaRules: deps.wicaRules ?? [],
    ...(deps.rules ? { rules: deps.rules } : {}),
    authorization: deps.authorization,
    ...(deps.embeddings ? { embeddings: deps.embeddings } : {}),
    ...(deps.instructions === undefined ? {} : { instructions: deps.instructions }),
    ...(deps.waitMs === undefined ? {} : { waitMs: deps.waitMs }),
    ...(deps.maxDepth === undefined ? {} : { maxDepth: deps.maxDepth }),
  })
  const runner = createRunner({
    store,
    journal,
    harness: assembled.harness,
    rewrite: (agent, before) => rewriteJournal(agent, before),
    model: assembled.model,
    notifier,
    quotas: deps.quotas,
    streamOf: deps.streamOf,
    now: deps.now,
    holder: deps.holder,
    ...(deps.live ? { live: deps.live } : {}),
    ...(deps.maxSteps === undefined ? {} : { maxSteps: deps.maxSteps }),
    ...(deps.stopWatchMs === undefined ? {} : { stopWatchMs: deps.stopWatchMs }),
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

  /** A conversation of the person, within what limits its maker when the person did not make it. */
  function newConversation(
    personId: string,
    request: NewAgent,
    agent: Conversation['agent'],
    limits: Limits | null,
  ): Conversation {
    const asked: Grants =
      agent === null
        ? EVERY_GRANT
        : {
            connector: unique(request.connectors ?? []),
            machine: unique(request.machines ?? null),
            skill: unique(request.skills ?? null),
            model: unique(request.models ?? null),
          }
    const asIs: Limits = {
      grants: asked,
      rules: [],
      organizationId: request.organizationId ?? null,
    }
    return {
      id: deps.newId(),
      owner: personId,
      ...(limits === null ? asIs : withinMaker(limits, asked)),
      agent,
      parentId: null,
      title: request.name,
      // Wica writes the instructions of the conversations it makes now (ADR 0035).
      instructions: '',
      model: request.model ?? null,
      toolMode: request.toolMode ?? 'fixed',
      stopped: false,
      webhookToken: null,
      rewrites: 0,
      toolsChanged: false,
      createdAt: deps.now(),
      deletedAt: null,
    }
  }

  /**
   * Fails with `NameTaken` when another agent of the person, out of the trash, has `name` (ADR
   * 0034). Sub-agents do not count.
   */
  async function nameFree(
    personId: string,
    name: string,
    except: string | null,
  ): Promise<Result<void, AgentFailure>> {
    const agents = await store.agentsOf(personId, 'agent')
    if (!agents.ok) return agents
    const key = nameKey(name)
    const taken = agents.value.some(
      (a) => a.id !== except && a.deletedAt === null && nameKey(a.title) === key,
    )
    return taken ? fail({ _tag: 'NameTaken', name: name.trim() }) : ok(undefined)
  }

  /**
   * Gives the conversation `grants`. In the fixed mode its tools were listed when its journal
   * opened, so the change rewrites it at the person's next message (ADR 0033); in the open mode the
   * tools are listed at each call, and the change needs no rewrite.
   */
  function regrant(conversation: Conversation, grants: Grants) {
    const rewrite = conversation.toolMode === 'fixed' || conversation.toolsChanged
    return store.updateConversation(conversation.id, { grants, toolsChanged: rewrite })
  }

  /** Narrows every sub-agent below `parent` to what its parent has (ADR 0040). */
  async function narrowBelow(parent: Conversation): Promise<Result<void, AgentFailure>> {
    const children = await store.childrenOf(parent.id)
    if (!children.ok) return children
    for (const child of children.value) {
      const grants = delegate(parent, child.grants)
      if (sameGrants(grants, child.grants)) continue
      const changed = await regrant(child, grants)
      if (!changed.ok) return changed
      const below = await narrowBelow(changed.value)
      if (!below.ok) return below
    }
    return ok(undefined)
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

  /**
   * What limits a conversation made for `organizationId`, once the person may place it there:
   * nothing more when the person makes it, else its maker's limits and budget.
   */
  async function limitsFor(
    personId: string,
    organizationId: string | null | undefined,
    maker: Maker | undefined,
  ): Promise<
    Result<{ readonly limits: Limits | null; readonly budget: Budget | null }, AgentFailure>
  > {
    if (maker === undefined) {
      const placed = await mayPlace(personId, organizationId ?? null)
      return placed.ok ? ok({ limits: null, budget: null }) : placed
    }
    if (maker.kind === 'program') {
      const placed = await mayPlace(personId, organizationId ?? null)
      if (!placed.ok) return placed
      const personal = await store.permissionRules(personId)
      if (!personal.ok) return personal
      const rules = rulesOfProgram(personal.value, maker.program)
      const limits = { grants: maker.grants, rules, organizationId: organizationId ?? null }
      return ok({ limits, budget: null })
    }
    const found = await owned(personId, maker.conversationId)
    if (!found.ok) return found
    if (organizationId !== undefined && organizationId !== found.value.organizationId)
      return fail({ _tag: 'OutsidePlace' })
    const placed = await mayPlace(personId, found.value.organizationId)
    if (!placed.ok) return placed
    const path = await budgetPath(store, found.value)
    if (!path.ok) return path
    const own = await deps.quotas.ownLimits(path.value)
    if (!own.ok) return fail({ _tag: 'StorageUnavailable', cause: own.failure })
    return ok({ limits: found.value, budget: own.value })
  }

  /** Stores a new conversation, its budget first: it never exists without the limits it has. */
  async function keep(
    conversation: Conversation,
    budget: Budget | null,
  ): Promise<Result<Conversation, AgentFailure>> {
    if (budget !== null && (budget.cap !== null || budget.dailyWakes !== null)) {
      const path = await budgetPath(store, conversation)
      if (!path.ok) return path
      const capped = await deps.quotas.setCap(path.value, budget.cap)
      if (!capped.ok) return fail({ _tag: 'StorageUnavailable', cause: capped.failure })
      const limited = await deps.quotas.setWakeLimit(path.value, budget.dailyWakes)
      if (!limited.ok) return fail({ _tag: 'StorageUnavailable', cause: limited.failure })
    }
    return store.createConversation(conversation)
  }

  /** The conversation's current journal, or the failure to read it. */
  const journalOf = (conversationId: string) => readOf(journal, conversationId)

  /**
   * Writes a deferred context into the journal `target` of `agent`, through its harness, which
   * opens that journal first with the agent's instructions and tools when it is empty. `key`
   * writes it once, however many times it is sent.
   */
  async function writeContext(
    agent: Conversation,
    target: string,
    text: string,
    key: string,
    note?: RewriteNote,
  ): Promise<void> {
    const at = journalAt(deps.journal, agent.id, target, note && { [REWRITE_META]: note })
    const harness = await assembled.harness(agent, at)
    const events = harness.send(agent.id, {
      type: 'context',
      role: 'user',
      trust: 'owner',
      defer: true,
      parts: [{ type: 'text', text }],
      at: deps.now().toISOString(),
      key,
    })
    // A failure, such as another request that opened it first, shows in the journal read next.
    for await (const event of events) if (event.type === 'failed') break
  }

  /**
   * Opens the journal `target` of `agent` with its instructions and tools and the context
   * `opening`, then writes `items` after them, which are another journal's without its opening.
   * Done again, such as after a request sent twice, it keeps what is there.
   */
  async function openWith(
    agent: Conversation,
    target: string,
    opening: { readonly text: string; readonly key: string; readonly note?: RewriteNote },
    items: readonly Item[],
  ): Promise<Result<void, AgentFailure>> {
    if (items.length === 0) return ok(undefined)
    let present = await readOf(deps.journal, target)
    if (!present.ok) return present
    if (present.value.length === 0) {
      await writeContext(agent, target, opening.text, opening.key, opening.note)
      present = await readOf(deps.journal, target)
      if (!present.ok) return present
    }
    const length = present.value.length
    if (length >= 2 + items.length) return ok(undefined)
    const last = present.value[1]
    if (length !== 2 || present.value[0]?.kind !== 'opened' || last === undefined)
      return fail({ _tag: 'StorageUnavailable', cause: 'the agent could not open its journal' })
    const appended = await deps.journal
      .append(target, last.id, items)
      .then(() => null)
      .catch((cause: unknown) => cause)
    if (appended === null) return ok(undefined)
    const after = await readOf(deps.journal, target)
    if (after.ok && after.value.length >= 2 + items.length) return ok(undefined)
    return fail({ _tag: 'StorageUnavailable', cause: appended })
  }

  /**
   * The journal of the agent given to a conversation (ADR 0023): the harness opens it with the
   * agent's instructions and tools, then a note says where it comes from, then come the items of
   * the conversation, after its own opening.
   */
  const openGivenAgent = (agent: Conversation, source: Conversation, items: readonly Item[]) =>
    openWith(
      agent,
      currentJournal(agent),
      {
        text: `This conversation goes on from the conversation "${source.title}", which had no agent. What was said there follows.`,
        key: `given:${source.id}`,
      },
      items[0]?.kind === 'opened' ? items.slice(1) : items,
    )

  /**
   * Rewrites the agent's conversation in place (ADR 0033): opens its next journal with its
   * instructions and tools as they are now, writes there its current journal up to `before`, or
   * all of it without `before`, then a note listing the tool calls that ran in the part cut, and
   * makes that journal the current one. The runner calls it while it holds the agent, so nothing
   * else writes the journals meanwhile; run again after a failure, it goes on where it stopped.
   */
  async function rewriteJournal(
    agent: Conversation,
    before: string | undefined,
  ): Promise<Result<Conversation, AgentFailure>> {
    const items = await readOf(deps.journal, currentJournal(agent))
    if (!items.ok) return items
    const cut =
      before === undefined ? items.value.length : items.value.findIndex((i) => i.id === before)
    if (cut < 0) return ok(agent)
    const known = deps.knownTo ? await deps.knownTo(agent.owner) : ok(Known.NONE)
    if (!known.ok) return known
    const start = items.value[0]?.kind === 'opened' ? 1 : 0
    const kept = items.value.slice(start, Math.max(cut, start))
    const rewrites = agent.rewrites + 1
    const target = currentJournal({ id: agent.id, rewrites })
    const opened = await openWith(
      agent,
      target,
      { text: OPENING_NOTE, key: `rewrite:${rewrites}`, note: 'opening' },
      kept,
    )
    if (!opened.ok) return opened
    const note = ranNote(items.value.slice(cut), sightOver(known.value, items.value))
    if (note !== null) {
      await writeContext(agent, target, note, `rewrite:${rewrites}:ran`, 'ran')
      const written = await readOf(deps.journal, target)
      if (!written.ok) return written
      if (written.value.at(-1)?.meta?.[REWRITE_META] !== 'ran')
        return fail({
          _tag: 'StorageUnavailable',
          cause: 'the note of the rewrite was not written',
        })
    }
    // The model may give its next calls the identifiers of the ones it no longer sees. The harness
    // gives each call of a journal its own identifier, so none of these is a call that stays.
    const gone = callsIn(items.value.slice(cut))
    const forgotten = (await deps.services?.forget(agent.id, gone)) ?? ok(undefined)
    if (!forgotten.ok) return fail({ _tag: 'StorageUnavailable', cause: forgotten.failure })
    return store.updateConversation(agent.id, { rewrites, toolsChanged: false })
  }

  /**
   * Writes `items` into the conversation's current journal once: a journal that holds them
   * already, from a hand-over done again, keeps them.
   */
  async function copyJournal(
    id: string,
    items: readonly Item[],
  ): Promise<Result<void, AgentFailure>> {
    if (items.length === 0) return ok(undefined)
    const copied = await journal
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
    for (const conversation of tree.value)
      for (const id of journalsOf(conversation)) {
        const erased = await deps.log.erase(deps.streamOf(id))
        if (!erased.ok) return fail({ _tag: 'StorageUnavailable', cause: erased.failure.cause })
      }
    if (deps.services)
      for (const { id } of tree.value) {
        const forgotten = await deps.services.forget(id)
        if (!forgotten.ok) return fail({ _tag: 'StorageUnavailable', cause: forgotten.failure })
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
    for (const conversation of tree) background(runner.stop(conversation.id, { kind: 'person' }))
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

  /**
   * Whether the person of the conversation `agentId` may talk to it now, which the one
   * authorization decides (ADR 0040); a conversation that is gone is no one's to hold.
   */
  async function mayWake(agentId: string): Promise<Result<boolean, AgentFailure>> {
    const found = await store.conversation(agentId)
    if (!found.ok) return found
    const conversation = found.value
    if (conversation === null) return ok(true)
    const allowed = await deps.authorization.may(
      asPerson(conversation.owner),
      'conversation.talk',
      conversationResource(conversation),
    )
    return allowed.ok
      ? ok(allowed.value)
      : fail({ _tag: 'StorageUnavailable', cause: allowed.failure.cause })
  }

  /**
   * Fires what is due, once each (ADR 0007). The timers of an agent whose person may not talk to it
   * wait where they are, not fired and not moved, so they fire once when the person may again, as
   * after a time Wica was down. Returns the agents whose timers wait.
   */
  async function fireTimers(): Promise<Result<ReadonlySet<string>, AgentFailure>> {
    const now = deps.now()
    const waiting = new Set<string>()
    for (;;) {
      const due = await store.dueTimers(now, 100, [...waiting])
      if (!due.ok) return due
      let held = false
      for (const timer of due.value) {
        if (waiting.has(timer.agentId)) continue
        const allowed = await mayWake(timer.agentId)
        if (!allowed.ok) return allowed
        if (!allowed.value) {
          waiting.add(timer.agentId)
          held = true
          continue
        }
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
      // What was held is left out of the next look, which ends once none is held.
      if (!held) return ok(waiting)
    }
  }

  return {
    drain: runner.drain,

    async create(personId, request, maker) {
      const started = await limitsFor(personId, request.organizationId, maker)
      if (!started.ok) return started
      const free = await nameFree(personId, request.name, null)
      if (!free.ok) return free
      const { limits, budget } = started.value
      const named = { ...request, name: request.name.trim() }
      return keep(newConversation(personId, named, 'agent', limits), budget)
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
      if (agent.value.agent !== 'agent') return store.updateConversation(agentId, { title })
      const free = await nameFree(personId, title, agentId)
      if (!free.ok) return free
      return store.updateConversation(agentId, { title: title.trim() })
    },
    async setGrants(personId, agentId, wanted) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      if (agent.value.agent === null) return fail({ _tag: 'NotAnAgent', conversationId: agentId })
      const { temporary: timed, ...wantedLists } = wanted
      const before = agent.value.grants
      const listed = {
        ...before,
        ...Object.fromEntries(
          Object.entries(wantedLists).map(([kind, list]) => [kind, unique(list ?? null)]),
        ),
      } as Grants
      // What ends by itself stays, unless the person just changed that same resource for good.
      const temporary = (timed ?? before.temporary ?? []).filter(
        (it) =>
          new Date(it.until) > deps.now() &&
          (timed !== undefined || lists(before, it.kind, it.id) === lists(listed, it.kind, it.id)),
      )
      const grants = { ...listed, temporary } as Grants
      // A sub-agent never gets more than its parent.
      if (agent.value.parentId !== null) {
        const parent = await store.conversation(agent.value.parentId)
        if (!parent.ok) return parent
        if (parent.value !== null) Object.assign(grants, delegate(parent.value, grants))
      }
      if (sameGrants(grants, agent.value.grants)) return agent
      const changed = await regrant(agent.value, grants)
      if (!changed.ok) return changed
      // Each sub-agent below narrows to what its parent has now.
      const narrowed = await narrowBelow(changed.value)
      return narrowed.ok ? changed : narrowed
    },
    async setRules(personId, agentId, rules) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      if (agent.value.agent === null) return fail({ _tag: 'NotAnAgent', conversationId: agentId })
      return store.updateConversation(agentId, { rules })
    },
    async setStopped(personId, agentId, stopped) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      const changed = await store.updateConversation(agentId, { stopped })
      if (changed.ok) {
        if (stopped) background(runner.stop(agentId, { kind: 'person' }))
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
    async restore(personId, conversationId, name) {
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
      // An agent that comes back must not share its name with another of the person's agents
      // (ADR 0034): the one asked for may come back under a new name.
      const renamed = name === undefined ? undefined : name.trim()
      for (const c of chain) {
        if (c.agent !== 'agent') continue
        const title = c.id === conversationId && renamed !== undefined ? renamed : c.title
        const free = await nameFree(personId, title, c.id)
        if (!free.ok) return free
      }
      if (renamed !== undefined && conversation.value.agent === 'agent') {
        const changed = await store.updateConversation(conversationId, { title: renamed })
        if (!changed.ok) return changed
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

    async startConversation(personId, title, organizationId, maker) {
      const started = await limitsFor(personId, organizationId, maker)
      if (!started.ok) return started
      const { limits, budget } = started.value
      const asked = { name: title, organizationId: organizationId ?? null }
      return keep(newConversation(personId, asked, null, limits), budget)
    },
    searchConversations: (personId, query) => store.searchConversations(personId, query, 50),
    async giveAgent(personId, conversationId, request, maker) {
      const source = await live(personId, conversationId)
      if (!source.ok) return source
      if (source.value.agent !== null) return fail({ _tag: 'HasAgent', conversationId })
      const id = await givenId(personId, conversationId)
      const existing = await store.conversation(id)
      if (!existing.ok) return existing
      if (existing.value !== null) return ok(existing.value)
      // An agent gives one that works where it works itself, whatever the conversation is for.
      const organizationId =
        request.organizationId === undefined && maker?.kind !== 'agent'
          ? source.value.organizationId
          : request.organizationId
      const started = await limitsFor(personId, organizationId, maker)
      if (!started.ok) return started
      const free = await nameFree(personId, request.name, null)
      if (!free.ok) return free
      const agent: Conversation = {
        ...newConversation(
          personId,
          {
            ...request,
            name: request.name.trim(),
            organizationId: organizationId ?? null,
            model: request.model === undefined ? source.value.model : request.model,
            toolMode: request.toolMode ?? source.value.toolMode,
          },
          'agent',
          started.value.limits,
        ),
        id,
      }
      const items = await journalOf(conversationId)
      if (!items.ok) return items
      // The journal is written before the agent exists, so no one reads it half written.
      const opened = await openGivenAgent(agent, source.value, items.value)
      if (!opened.ok) return opened
      const created = await keep(agent, started.value.budget)
      if (created.ok) return created
      // Another request may have created it first.
      const found = await store.conversation(id)
      return found.ok && found.value !== null ? ok(found.value) : created
    },
    async rewrite(personId, conversationId, edit) {
      const source = await live(personId, conversationId)
      if (!source.ok) return source
      if (source.value.stopped) return fail({ _tag: 'AgentStopped', conversationId })
      const items = await journalOf(conversationId)
      if (!items.ok) return items
      const named = items.value.findIndex((item) => item.id === edit.itemId)
      // The same edit sent again after its rewrite ran finds its message in the new journal.
      if (named < 0 && edit.actionId !== undefined && sentBy(items.value, edit.actionId))
        return ok(source.value)
      // Regenerating names an item of the reply, which answers the last message before it.
      const at =
        edit.parts === undefined
          ? items.value.findLastIndex((item, i) => i <= named && isSent(item))
          : named
      const original = named < 0 ? undefined : items.value[at]
      const chosen = { reasoning: edit.reasoning, actionId: edit.actionId, model: edit.model }
      const message =
        original === undefined
          ? null
          : edit.parts === undefined || !isSent(original)
            ? sentAgain(original, chosen)
            : messageWake([...edit.parts], { ...chosen, from: edit.from })
      if (original === undefined || message === null)
        return fail({ _tag: 'UnknownMessage', conversationId, itemId: edit.itemId })
      const queued = await store.enqueue(
        conversationId,
        { ...message, rewrite: { before: original.id, from: source.value.rewrites } },
        deps.now(),
      )
      if (!queued.ok) return queued
      // The work under way stops first; then the queue runs the rewrite and the message.
      background(runner.stop(conversationId, { kind: 'person' }))
      return ok(source.value)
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
      return wakeAgent(agent.value, messageWake([...parts], options))
    },
    async waitingInput(personId, conversationId, callId) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      const items = await journalOf(found.value.id)
      if (!items.ok) return items
      const call = replay(items.value).calls.find((c) => c.callId === callId)
      const waits = call?.permission === 'pending' && call.result !== 'final' && !call.outcome
      return ok(waits ? { input: call.input, tool: call.tool } : null)
    },
    async alwaysRule(personId, conversationId, callId) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      const items = await journalOf(found.value.id)
      if (!items.ok) return items
      const request = pendingCall(items.value, found.value.id, callId)
      if (request === null) return ok(null)
      const rule = alwaysAllows(calledTool(request.tool, request.input).tool)
      const asked = { ...request, at: deps.now().toISOString() }
      const spared = await spares(
        {
          store,
          wicaRules: deps.wicaRules ?? [],
          ...(deps.rules ? { rules: deps.rules } : {}),
          ...(deps.services ? { services: deps.services } : {}),
        },
        found.value,
        asked,
        rule,
      )
      return ok(spared ? rule : null)
    },
    async decide(personId, agentId, callId, decision, inWords) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, permissionDecision(callId, decision, inWords))
    },
    async answer(personId, agentId, callId, answer, from) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, {
        source: sourceOf(from),
        input: {
          type: 'tool_outcome',
          callId,
          output: answerParts(answer),
          // The person's answer leaves the turn the trust it had.
          ...(from === undefined || from.kind === 'editor' ? {} : { trust: trustOf(from) }),
        },
      })
    },
    async answerTool(personId, agentId, callId, answer, from) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, {
        source: sourceOf(from),
        input: { type: 'tool_answer', callId, answer },
      })
    },
    async interrupt(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      background(runner.stop(agentId, { kind: 'person' }))
      return ok(undefined)
    },
    async resume(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, { source: { kind: 'person' }, input: { type: 'resume' } })
    },

    async setTimer(personId, agentId, request, setBy = 'person') {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const planned = plan(request, deps.now())
      if ('error' in planned) return fail({ _tag: 'InvalidTimer', reason: planned.error })
      const timer = {
        id: `timer-${deps.newId()}`,
        agentId,
        setBy,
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
    async pageMessage(agentId, callId, body, key) {
      const agent = await store.conversation(agentId)
      if (!agent.ok) return agent
      if (agent.value === null)
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      return wakeAgent(agent.value, pageWake(callId, body, key))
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
      const waiting = fired.value
      const released = await notifier.releaseHeld()
      if (!released.ok) return released
      const queued = await store.agentsWithQueue()
      if (!queued.ok) return queued
      for (const agentId of queued.value) background(runner.drain(agentId))
      const trashDue = await emptyTrash()
      if (!trashDue.ok) return trashDue
      const timerDue = await store.nextTimerAt([...waiting])
      if (!timerDue.ok) return timerDue
      // The timers that wait have no moment of their own, so they are looked at again.
      const again = waiting.size === 0 ? null : new Date(deps.now().getTime() + WAITING_AGAIN_MS)
      return ok(earlier(earlier(timerDue.value, trashDue.value), again))
    },
  }
}
