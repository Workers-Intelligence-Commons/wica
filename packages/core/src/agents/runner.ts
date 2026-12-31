// Runs an agent's queue: one input at a time, each through the harness, in steps of one model
// call so that Wica decides between two of them. Between two steps a message from the person
// enters, a stop interrupts, and a compaction the agent asked for runs. When a turn ends, Wica
// reads its final state and decides whether a wake-up, a notification or nothing follows.

import {
  type FinalState,
  type Harness,
  type Input,
  type Item,
  type ModelPort,
  type ModelUsage,
  type PromiseJournal,
  reachedTool,
  type SendFailure,
} from '@workers-intelligence-commons/harness'
import { union, UNKNOWN_ASKER } from '../authz/port.ts'
import { askedNext, askersOf, isQuestion, isUnderWay, refusedCall } from './asked.ts'
import {
  type Language,
  MODEL_CALL_META,
  type ModelCallMeta,
  STOPPED_BY_META,
  TOOL_RUN_META,
  type ToolRunMeta,
} from '@workers-intelligence-commons/wica-client/api'
import { asleepAt } from '@workers-intelligence-commons/wica-client/api'
import {
  journalId,
  reasoningChannel,
  replyChannel,
} from '@workers-intelligence-commons/wica-client/protocol'
import { Effect, Stream } from 'effect'
import type { QuotaPath, Quotas } from '../quotas/port.ts'
import { quotaPath } from '../quotas/port.ts'
import type { CallListener } from './assemble.ts'
import { REQUESTED_SUMMARY_PROMPT, requestedRange, summaryRequest } from './compaction.ts'
import { askNotice, newsNotices, type Notice, stoppedNotice } from './notices.ts'
import type { Notifier } from './notifier.ts'
import { ok, type Result } from '../result.ts'
import { reasonIn, type Say, sayIn } from '../texts/port.ts'
import {
  currentJournal,
  DEADLINE_TIMER,
  type Conversation,
  type AgentStore,
  type QueuedWake,
  type Rewrite,
  selfOf,
  type StorageUnavailable,
  type Stopper,
  type Wake,
  type WakeSource,
} from './port.ts'
import { COMPACT } from './tools.ts'
import { inputOf, limitWake, WAKE_META, withWakeSource } from './wakes.ts'
import { isBirthOver } from './wicamarade.ts'

const DAY_MS = 86_400_000

/** Text the model writes, pushed live to the conversation's readers and never stored. */
export type LiveText = {
  live(stream: string, channel: string, offset: number, text: string): Promise<void>
  liveEnd(stream: string, channel: string): Promise<void>
  /** Calls `again` each time a reader lacks what already streamed, until the returned function. */
  liveWanted(stream: string, again: () => void): () => void
}

export type RunnerDeps = {
  /** The language a person reads, which what notifies them is written in (ADR 0098). */
  readonly languageOf: (personId: string) => Promise<Language>
  readonly store: AgentStore
  /**
   * The journals of every conversation, on the sync streams' storage: under a conversation's
   * identifier, its current journal.
   */
  readonly journal: PromiseJournal
  /**
   * Rewrites the agent's conversation (ADR 0033, 0061) into a new journal that holds a journal up
   * to the point `rewrite` names, or the current one whole without it, with its tools listed
   * again, and answers the agent as it is after. Without it, Wica rewrites nothing.
   */
  readonly rewrite?: (
    agent: Conversation,
    rewrite: Rewrite | undefined,
  ) => Promise<Result<Conversation, { readonly _tag: string }>>
  /**
   * Begins a new conversation at the end of the agent's thread (ADR 0057) and answers the agent as
   * it is after. Without it, a conversation never ends after a silence.
   */
  readonly begin?: (agent: Conversation) => Promise<Result<Conversation, { readonly _tag: string }>>
  /** Called once a turn of the conversation ended with nothing waiting, such as to hand its reply on. */
  readonly replied?: (agent: Conversation) => Promise<unknown>
  /** Called once a message left the queue unread, as who wrote it may not talk to the agent now. */
  readonly dropped?: (agent: Conversation, wake: Wake) => Promise<unknown>
  /**
   * The harness of an agent over `journal`, as the composition assembles it. `listener` hears its
   * calls to the model.
   */
  readonly harness: (
    agent: Conversation,
    journal: PromiseJournal,
    listener?: CallListener,
    birth?: boolean,
  ) => Promise<Harness>
  /** The model that writes the summary of a compaction the agent asked for. */
  readonly model: (agent: Conversation) => Promise<ModelPort>
  readonly notifier: Notifier
  /**
   * Whether the person of the agent may still talk to it (ADR 0081): while they may not, its queue
   * waits, and a running step is stopped within `accessWatchMs`. Without it, everyone may.
   */
  readonly mayWork?: (agentId: string) => Promise<Result<boolean, { readonly _tag: string }>>
  /**
   * Whether each of these people, none of them the owner, may still talk to the agent (ADR 0082):
   * what they sent leaves the queue once they may not, and the turn they asked for stops. Without
   * it, everyone may.
   */
  readonly mayAsk?: (
    agentId: string,
    askers: readonly string[],
  ) => Promise<Result<boolean, { readonly _tag: string }>>
  /**
   * Whether each of these people, none of them the owner, manages the agent, and so chooses its
   * model with a message (ADR 0082). Without it, everyone does.
   */
  readonly mayManage?: (
    agentId: string,
    people: readonly string[],
  ) => Promise<Result<boolean, { readonly _tag: string }>>
  readonly accessWatchMs?: number
  /** Called once a timer moved, for a platform that sets an alarm for its moment. */
  readonly scheduled?: () => void
  /** Counts wake-ups against each agent's daily limit; without it, there is no limit. */
  readonly quotas?: Pick<Quotas, 'takeWake'>
  /**
   * Counts one answer for each of these people who has a daily count, such as a guest (ADR 0087);
   * `false` when one has none left today. Without it, nobody has one.
   */
  readonly countAnswer?: (
    people: readonly string[],
  ) => Promise<Result<boolean, { readonly _tag: string }>>
  readonly live?: LiveText
  /** The sync stream of a journal. */
  readonly streamOf: (journal: string) => string
  readonly now: () => Date
  /** Names this process when it claims an agent. */
  readonly holder: string
  /** How long a claim lasts without being renewed. */
  readonly leaseMs?: number
  /** Model calls one input may lead to before Wica ends the turn and tells the person. */
  readonly maxSteps?: number
  /**
   * How often, in milliseconds, a running step looks for a stop that another process stored. A
   * stop given to this process reaches the step at once.
   */
  readonly stopWatchMs?: number
}

export type Runner = {
  /** Queues a wake-up for the agent, then runs its queue unless someone else runs it. */
  deliver(agentId: string, wake: Wake): Promise<boolean>
  /** Runs the agent's queue until it is empty, unless someone else runs it. */
  drain(agentId: string): Promise<void>
  /**
   * Stops the agent's work, here or wherever it runs, as `by` asks (ADR 0060). A reply being
   * written stops where it is and stays in the conversation.
   */
  stop(agentId: string, by: Stopper): Promise<void>
  /** Looks at once whether who the agent works for may still talk to it, rather than in a moment. */
  accessChanged(agentId: string): Promise<void>
}

/** Whether it is a message of a person, or of a program the owner connected. */
const isOutsideMessage = ({ source, input }: Wake) =>
  (source.kind === 'person' && (input.type === 'message' || input.type === 'agent_message')) ||
  (source.kind === 'program' && input.type === 'agent_message')

/** Wake-ups an agent's daily limit counts: those it did not get from the person or its own work. */
const countsAsWake = (wake: Wake) =>
  wake.source.kind === 'timer' ||
  wake.source.kind === 'check' ||
  wake.source.kind === 'webhook' ||
  wake.source.kind === 'mcp' ||
  wake.source.kind === 'agent'

/** Whether it comes from what someone had asked for, a timer or a check, rather than from them. */
const goesOnAlone = ({ source }: Wake) => source.kind === 'timer' || source.kind === 'check'

/**
 * The node of the tree of caps an agent's spending and wake-ups count at. It fails when a maker
 * cannot be read, rather than count at another node and escape its caps.
 */
export async function budgetPath(
  store: AgentStore,
  agent: Conversation,
): Promise<Result<QuotaPath, StorageUnavailable>> {
  // An agent spends from the agent that made it, until the person gives it a budget of its own
  // (ADR 0057); a seat spends as its agent.
  const self = selfOf(agent)
  let root = agent
  if (self !== agent.id) {
    const found = await store.conversation(self)
    if (!found.ok) return found
    if (found.value !== null) root = found.value
  }
  for (let depth = 0; root.madeBy !== null && depth < 100; depth++) {
    const maker = await store.conversation(root.madeBy)
    if (!maker.ok) return maker
    // An agent whose maker is gone spends from its own budget.
    if (maker.value === null) break
    root = maker.value
  }
  return ok(
    quotaPath({
      personId: root.owner,
      agentId: root.id,
      ...(root.organizationId === null ? {} : { organizationId: root.organizationId }),
    }),
  )
}

type StepResult =
  | {
      readonly kind: 'final'
      readonly final: FinalState
      readonly last: Item | undefined
      /** Who stopped the step while it ran, when someone did. */
      readonly stoppedBy: Stopper | undefined
    }
  | { readonly kind: 'failed'; readonly failure: SendFailure }

/** The times of a step's model calls and tool runs, which its journal writes on their items. */
type CallClock = {
  /**
   * Records the model called, and when it sent its first text and its reasoning since the last
   * write.
   */
  readonly listener: CallListener
  /**
   * The items, with what was measured on the item that carries a model call's usage and on the
   * results of the tools the step ran.
   */
  readonly stamp: (items: readonly Item[]) => Item[]
}

/**
 * Measures each model call and each tool run of a step from Wica's last write before it, after
 * which the harness goes on to the call or the run, until the write of what came of it. The
 * step's first write holds its input, which measures nothing. The model is the one the agent names
 * until the listener hears which one answers.
 */
function callClock(named: string | null, now: () => Date): CallClock {
  let model = named
  let since = now().getTime()
  let firstText: number | undefined
  let reasoning: { readonly from: number; readonly to: number } | undefined
  let input = true
  return {
    listener: {
      calls: (chosen) => {
        model = chosen
      },
      hear: (event) => {
        const at = now().getTime()
        if (event.type === 'text_delta') firstText ??= at - since
        if (event.type === 'reasoning_delta') reasoning = { from: reasoning?.from ?? at, to: at }
      },
    },
    stamp: (items) => {
      const at = now().getTime()
      const run: ToolRunMeta = { durationMs: at - since }
      const measured: ModelCallMeta = {
        model,
        ...(firstText === undefined ? {} : { firstTextMs: firstText }),
        ...(reasoning === undefined || reasoning.from === reasoning.to
          ? {}
          : { reasoningMs: reasoning.to - reasoning.from }),
        durationMs: at - since,
      }
      since = at
      firstText = undefined
      reasoning = undefined
      const ran = !input
      input = false
      return items.map((item) => {
        if ('usage' in item && item.usage !== undefined)
          return { ...item, meta: { ...item.meta, [MODEL_CALL_META]: measured } } as Item
        if (ran && item.kind === 'tool_result' && item.receipt !== true)
          return { ...item, meta: { ...item.meta, [TOOL_RUN_META]: run } } as Item
        return item
      })
    },
  }
}

/**
 * The items, with who stopped the reply on the one that ends a reply that was stopped, and on the
 * `interrupted` item that ends a conversation stopped while a step ran.
 */
const stampStopper = (items: readonly Item[], by: Stopper | undefined): Item[] =>
  items.map((item) =>
    by !== undefined &&
    (item.kind === 'interrupted' || ('stopped' in item && item.stopped === true))
      ? ({ ...item, meta: { ...item.meta, [STOPPED_BY_META]: by } } as Item)
      : item,
  )

/**
 * A journal whose first write of a call carries the wake-up's source on the input's item, whose
 * writes of a model's response and of a tool's result carry what was measured of them, and whose
 * write of a stopped reply carries who stopped it.
 */
function journalFor(
  base: PromiseJournal,
  input: Input,
  wake: Wake | undefined,
  clock: CallClock,
  stoppedBy: () => Stopper | undefined,
): PromiseJournal {
  let first = wake !== undefined
  return {
    read: (id) => base.read(id),
    setMeta: (id, itemId, meta) => base.setMeta(id, itemId, meta),
    append: (id, expectedLast, items) => {
      const stamped = stampStopper(clock.stamp(items), stoppedBy())
      if (!first || wake === undefined) return base.append(id, expectedLast, stamped)
      first = false
      return base.append(id, expectedLast, withWakeSource(stamped, input, wake))
    },
  }
}

/**
 * Calls `stop` with who asked each time a stop is stored for the agent, which another process may
 * have stored, until the returned function. Without it, only a stop given to this process would
 * reach the step it runs.
 */
function watchStop(
  store: Pick<AgentStore, 'stopAsked'>,
  agentId: string,
  everyMs: number,
  stop: (by: Stopper) => void,
): () => void {
  let ended = false
  let handle: ReturnType<typeof setTimeout> | undefined
  const look = async () => {
    const asked = await store.stopAsked(agentId).catch(() => undefined)
    if (ended) return
    if (asked?.ok && asked.value !== null) stop(asked.value)
    else handle = setTimeout(() => void look(), everyMs)
  }
  handle = setTimeout(() => void look(), everyMs)
  return () => {
    ended = true
    clearTimeout(handle)
  }
}

export function createRunner(deps: RunnerDeps): Runner {
  const leaseMs = deps.leaseMs ?? 10 * 60_000
  const maxSteps = deps.maxSteps ?? 200
  /** What looks whether the step each agent runs here may go on. */
  const looking = new Map<string, () => Promise<void>>()
  /** What stops the step each agent runs here, as whoever asks for the stop. */
  const running = new Map<string, (by: Stopper) => void>()
  const draining = new Set<string>()
  /** The agents whose drain was asked for while this process drained them already. */
  const again = new Set<string>()
  /** The agents told today that they reached their daily limit, each with its day. */
  const limited = new Map<string, string>()
  /** The queued wake-ups already counted against their daily limit, by agent and position. */
  const charged = new Set<string>()

  /** Whether the person of the agent may talk to it now; `null` when that cannot be known. */
  async function mayWork(agentId: string): Promise<boolean | null> {
    if (deps.mayWork === undefined) return true
    const may = await deps.mayWork(agentId).catch(() => null)
    return may?.ok ? may.value : null
  }

  /** Whether those who ask may still talk to the agent; `null` when that cannot be known. */
  async function mayAsk(agentId: string, askers: readonly string[]): Promise<boolean | null> {
    // Whoever is not known has no access to lose: what they may reach is nothing already.
    const known = askers.filter((id) => id !== UNKNOWN_ASKER)
    if (deps.mayAsk === undefined || known.length === 0) return true
    const may = await deps.mayAsk(agentId, known).catch(() => null)
    return may?.ok ? may.value : null
  }

  /**
   * Those whose earlier request is still unanswered, for the turn someone else begins: one who may
   * no longer talk to the agent does not stop it, and their words get nothing done in it.
   */
  const leftBy = (agentId: string, askers: readonly string[]) =>
    Promise.all(
      askers.map(async (id) => ((await mayAsk(agentId, [id])) === false ? UNKNOWN_ASKER : id)),
    )

  const lease = () => new Date(deps.now().getTime() + leaseMs)

  /**
   * Notifies the person of what `of` finds in the journal (ADR 0077). A notification that cannot be
   * sent, or a journal that cannot be read for it, must not stop the agent's queue.
   */
  async function notify(
    agent: Conversation,
    of: (items: readonly Item[], say: Say, language: Language) => readonly (Notice | null)[],
  ) {
    const items = await deps.journal.read(agent.id).catch(() => null)
    if (items === null) return
    const language = await deps.languageOf(agent.owner)
    for (const notice of of(items, sayIn(language), language))
      if (notice !== null) await deps.notifier.notify(notice)
  }
  const stopped = (
    agent: Conversation,
    said: (say: Say, name: string, language: Language) => Pick<Notice, 'title' | 'text'>,
  ) =>
    notify(agent, (items, say, language) => [
      stoppedNotice(agent, items, said(say, agent.title, language)),
    ])

  /**
   * One call to `send`. When the agent is stopped, here or by a stop another process stored, the
   * harness ends the call and keeps what the reply had written (ADR 0060).
   */
  async function step(
    /** With who asked for the turn, which everything it does carries. */
    agent: Conversation,
    input: Input,
    wake: Wake | undefined,
  ): Promise<StepResult> {
    const clock = callClock(agent.model, deps.now)
    let stoppedBy: Stopper | undefined
    const harness = await deps.harness(
      agent,
      journalFor(deps.journal, input, wake, clock, () => stoppedBy),
      clock.listener,
      wake?.source.kind === 'birth',
    )
    const controller = new AbortController()
    const stopHere = (by: Stopper) => {
      stoppedBy ??= by
      controller.abort()
    }
    running.set(agent.id, stopHere)
    const watching = watchStop(deps.store, agent.id, deps.stopWatchMs ?? 500, stopHere)
    const look = async () => {
      if (
        (await mayWork(agent.id)) === false ||
        (await mayAsk(agent.id, agent.begunBy ?? agent.askedBy ?? [])) === false
      )
        stopHere({ kind: 'access' })
    }
    looking.set(agent.id, look)
    const watchingAccess = setInterval(() => void look(), deps.accessWatchMs ?? 10_000)
    const stream = deps.streamOf(currentJournal(agent))
    let last: Item | undefined
    /** What each live channel sent: the reply's and the reasoning's, until their item is written. */
    const written = new Map<string, string>()
    /** The live text goes out in one order, so that what is sent again leaves no hole. */
    let sending = Promise.resolve()
    const inOrder = (send: () => Promise<void>) => (sending = sending.then(send))
    const say = (channel: string, text: string) => {
      const before = written.get(channel) ?? ''
      written.set(channel, before + text)
      return inOrder(async () => deps.live?.live(stream, channel, before.length, text))
    }
    const endLive = () => {
      const ended = [...written.keys()]
      written.clear()
      return inOrder(async () => {
        for (const channel of ended) await deps.live?.liveEnd(stream, channel)
      })
    }
    const unlisten = deps.live?.liveWanted(stream, () =>
      inOrder(async () => {
        for (const [channel, text] of written) await deps.live?.live(stream, channel, 0, text)
      }),
    )
    const sent = harness.send(agent.id, input, { stop: controller.signal })
    const events = sent[Symbol.asyncIterator]()
    try {
      for (;;) {
        const next = await events.next()
        if (next.done) return { kind: 'failed', failure: unexpectedEnd }
        const event = next.value
        switch (event.type) {
          case 'item':
            last = event.item
            await endLive()
            break
          case 'text_delta':
            await say(replyChannel(last?.id), event.text)
            break
          case 'reasoning_delta':
            await say(reasoningChannel(last?.id), event.text)
            break
          case 'final':
            return { kind: 'final', final: event.final, last, stoppedBy }
          case 'failed':
            return { kind: 'failed', failure: event.failure }
          default:
            break
        }
      }
    } finally {
      watching()
      clearInterval(watchingAccess)
      unlisten?.()
      await endLive()
      if (running.get(agent.id) === stopHere) running.delete(agent.id)
      if (looking.get(agent.id) === look) looking.delete(agent.id)
    }
  }

  /** Runs the compaction asked by `callId` and returns the outcome the call receives. */
  async function compact(
    agent: Conversation,
    callId: string,
    keep: string,
  ): Promise<{ text: string; isError: boolean }> {
    const items = await deps.journal.read(agent.id)
    const range = requestedRange(items, callId)
    if (range === undefined) return { text: 'There was nothing to compact yet.', isError: false }
    const at = deps.now().toISOString()
    const request = summaryRequest({
      items,
      range,
      keep,
      prompt: REQUESTED_SUMMARY_PROMPT,
      conversationId: agent.id,
      at,
    })
    const model = await deps.model(agent)
    const answer = await Effect.runPromise(Effect.result(Stream.runCollect(model.stream(request))))
    if (answer._tag === 'Failure') {
      return { text: `The compaction failed: ${String(answer.failure._tag)}.`, isError: true }
    }
    let usage: ModelUsage | undefined
    let summary = ''
    for (const event of answer.success) {
      if (event.type === 'usage') usage = event.usage
      if (event.type === 'part' && event.part.type === 'text') summary += event.part.text
    }
    if (summary.trim() === '')
      return { text: 'The compaction failed: the summary came back empty.', isError: true }
    const compacted: Item = {
      id: `${callId}:compacted`,
      at,
      kind: 'compacted',
      from: range.from,
      to: range.to,
      summary,
      ...(usage ? { usage } : {}),
    }
    try {
      await deps.journal.append(agent.id, items.at(-1)?.id ?? null, [compacted])
    } catch {
      return {
        text: 'The compaction failed: the conversation could not be written.',
        isError: true,
      }
    }
    return {
      text: 'Compacted. What came before this call is now a summary, followed by your instructions.',
      isError: false,
    }
  }

  /**
   * The agent with the model its sender chose for the message of `wake`, which it calls from this
   * input on. When the change cannot be written, or whoever asks does not manage the agent, it
   * keeps the model it had.
   */
  async function withChosenModel(agent: Conversation, wake: Wake): Promise<Conversation> {
    const { source } = wake
    const model = source.kind === 'person' || source.kind === 'program' ? source.model : undefined
    if (model === undefined || model === agent.model) return agent
    const others = askersOf(source, agent.owner)
    if (others.length > 0 && deps.mayManage !== undefined) {
      const may = await deps.mayManage(agent.id, others).catch(() => null)
      if (may === null || !may.ok || !may.value) return agent
    }
    const changed = await deps.store.updateConversation(agent.id, { model })
    return changed.ok ? changed.value : agent
  }

  /** The next message of the person or of a program, which enters at the next model call. */
  async function nextMessage(agent: Conversation): Promise<QueuedWake | undefined> {
    const { id: agentId, owner } = agent
    const queue = await deps.store.queued(agentId)
    if (!queue.ok) return undefined
    // A message that rewrites the conversation waits for its own turn.
    for (const wake of queue.value.filter((w) => isOutsideMessage(w) && w.rewrite === undefined)) {
      if ((await mayAsk(agentId, askersOf(wake.source, owner))) !== false) return wake
      // What someone wrote before they lost the access is dropped, and the turn goes on without it.
      await deps.store.dequeue(agentId, wake.seq)
      await deps.dropped?.(agent, wake)
    }
    return undefined
  }

  /** Ends the turn under way; `false` when the conversation could not be written. */
  async function interruptTurn(agent: Conversation): Promise<boolean> {
    const interrupted = await step(
      agent,
      { type: 'interrupt', at: deps.now().toISOString() },
      { source: { kind: 'person' }, input: { type: 'interrupt' } },
    )
    return interrupted.kind !== 'failed'
  }

  /**
   * Handles one queued wake-up to the end of its turn. Returns `false` when the queue should wait,
   * because the harness or the storage failed and the wake-up stays queued.
   */
  async function turn(taken: Conversation, wake: QueuedWake): Promise<boolean> {
    let agent = await withChosenModel(taken, wake)
    const began = deps.now()
    let input = inputOf(wake, began)
    let current: Wake | undefined = wake
    let pending: number | undefined = wake.seq
    let conflicts = 0
    for (let steps = 0; ;) {
      const before = await deps.journal.read(agent.id).catch(() => null)
      if (before === null) return false
      const { by, left, repeats = false } = askedNext(before, agent.owner, input, current?.source)
      // Nothing more is done for someone who may not talk to the agent any more.
      if ((await mayAsk(agent.id, by)) === false) {
        if (isUnderWay(before, agent.owner)) {
          if (!(await interruptTurn(agent))) return false
          // The turn they had is over, and what comes now is asked anew.
          if (pending !== undefined) continue
          return true
        }
        const refused = refusedCall(input)
        if (refused === null) {
          if (pending !== undefined) {
            await deps.store.dequeue(agent.id, pending)
            await deps.dropped?.(agent, current ?? wake)
          }
          return true
        }
        input = refused
      }
      agent = { ...agent, askedBy: union(by, await leftBy(agent.id, left)), begunBy: by, repeats }
      const result = await step(agent, input, current)
      if (result.kind === 'failed') {
        // Someone wrote in between: the input is sent again, and its key makes it write once.
        if (result.failure._tag === 'JournalConflict' && conflicts++ < 3) continue
        // An input the conversation cannot take, such as a decision on a call it does not hold,
        // never will: it leaves the queue.
        if (result.failure._tag === 'UnknownCall' || result.failure._tag === 'InvalidInput') {
          if (pending !== undefined) await deps.store.dequeue(agent.id, pending)
          return true
        }
        const failure = result.failure._tag
        await stopped(agent, (say, name) => ({
          title: say('notices', 'couldNotTitle', { name }),
          text: say('notices', 'couldNotText', { failure }),
        }))
        return false
      }
      if (pending !== undefined) {
        await deps.store.dequeue(agent.id, pending)
        pending = undefined
      }
      const stopAsked = await deps.store.takeStop(agent.id)
      // A step the stop ended already wrote the interruption; one a stop reached between two
      // steps, or after the last one, gets it now.
      if (result.stoppedBy !== undefined) return true
      if (stopAsked.ok && stopAsked.value !== null) {
        return interruptTurn(agent)
      }
      await deps.store.claim(agent.id, deps.holder, deps.now(), lease())
      const { final, last } = result
      switch (final.type) {
        case 'call_back': {
          if (last?.kind === 'model_failed') {
            const error = String(last.error)
            await stopped(agent, (say, name, language) => ({
              title: say('notices', 'stoppedTitle', { name }),
              text: say('notices', 'stoppedText', { error: reasonIn(language, error) }),
            }))
            return true
          }
          if (++steps >= maxSteps) {
            const count = steps
            await stopped(agent, (say, name) => ({
              title: say('notices', 'pausedTitle', { name }),
              text: say('notices', 'pausedText', { count }),
            }))
            return true
          }
          const message = await nextMessage(agent)
          if (message !== undefined) {
            agent = await withChosenModel(agent, message)
            input = inputOf(message, deps.now())
            current = message
            pending = message.seq
          } else {
            input = { type: 'resume', at: deps.now().toISOString() }
            current = undefined
          }
          continue
        }
        case 'waiting':
        case 'deadline': {
          const state = await (await deps.harness(agent, deps.journal)).replay(agent.id)
          if ('_tag' in state) return false
          const toolMode = state.opened?.toolMode ?? 'fixed'
          const compacting = state.calls.find((c) => {
            if (!final.callIds.includes(c.callId) || c.permission !== 'allow') return false
            return reachedTool(c, toolMode).tool === COMPACT
          })
          if (compacting !== undefined) {
            const reached = reachedTool(compacting, toolMode)
            const keep = (reached.input as { keep?: unknown } | null)?.keep
            const outcome = await compact(
              agent,
              compacting.callId,
              typeof keep === 'string' ? keep : '',
            )
            input = {
              type: 'tool_outcome',
              callId: compacting.callId,
              output: [{ type: 'text', text: outcome.text }],
              ...(outcome.isError ? { isError: true } : {}),
              at: deps.now().toISOString(),
            }
            current = undefined
            continue
          }
          if (final.type === 'deadline') {
            await deps.store.setTimer({
              id: DEADLINE_TIMER,
              agentId: agent.id,
              setBy: 'agent',
              askedBy: null,
              note: 'deadline of a call that waits',
              nextAt: new Date(final.at),
              everyMs: null,
              movedFrom: null,
            })
          }
          const permissions = state.calls.filter(
            (c) => final.callIds.includes(c.callId) && c.permission === 'pending',
          )
          // A question of `ask_user`, or one a tool asked while it ran, such as an MCP server's.
          const questions = state.calls.filter(
            (c) => final.callIds.includes(c.callId) && isQuestion(c, toolMode),
          )
          if (questions.length > 0) {
            const callIds = questions.map(({ callId }) => callId)
            await notify(agent, (items, say) => [
              askNotice(agent, items, 'question', callIds, {
                title: say('notices', 'questionTitle', { name: agent.title }),
                text: say('notices', 'questionText'),
              }),
            ])
          }
          if (permissions.length > 0) {
            const tools = permissions.map((c) => reachedTool(c, toolMode).tool).join(', ')
            const callIds = permissions.map(({ callId }) => callId)
            await notify(agent, (items, say) => [
              askNotice(agent, items, 'permission', callIds, {
                title: say('notices', 'permissionTitle', { name: agent.title }),
                text: say('notices', 'permissionText', { tools }),
              }),
            ])
          }
          return true
        }
        case 'context_exceeded':
          await stopped(agent, (say, name) => ({
            title: say('notices', 'stuckTitle', { name }),
            text: say('notices', 'stuckText'),
          }))
          return true
        case 'done':
          await deps.replied?.(agent)
          await notify(agent, (items, say) => newsNotices(agent, items, began, say))
          return true
      }
    }
  }

  /**
   * Has a timer that fired past the agent's daily limit wait for `until`, when the count starts
   * again: it fires then, once, whatever the number of times that came meanwhile. One cancelled
   * since stays so. Answers whether the storage took it.
   */
  async function waitUntil(
    agentId: string,
    source: Extract<WakeSource, { kind: 'timer' }>,
    until: Date,
  ): Promise<boolean> {
    const timers = await deps.store.timersOf(agentId)
    if (!timers.ok) return false
    const { timerId: id, setBy, once: note } = source
    const [askedBy = null] = source.askedBy ?? []
    const timer = timers.value.find((it) => it.id === id)
    // Its other times go on counting from where they are.
    if (timer !== undefined && timer.everyMs !== null)
      return (
        await deps.store.moveTimer(timer, {
          nextAt: until,
          movedFrom: timer.movedFrom ?? timer.nextAt,
        })
      ).ok
    if (timer !== undefined || note === undefined) return true
    const plan = { nextAt: until, everyMs: null, movedFrom: null }
    const kept = { id, agentId, setBy, askedBy, note, ...plan }
    return (await deps.store.setTimer(kept)).ok
  }

  /**
   * Tells the person, once a day, that the agent reached its daily limit (ADR 0077): it stands in
   * the conversation, which makes a story, and it notifies. The agent reads it when it next works.
   */
  async function tellLimit(agent: Conversation, limit: number, until: Date) {
    const day = until.toISOString()
    if (limited.get(agent.id) === day) return
    const began = deps.now()
    const wake = limitWake(limit, until)
    const isTold = ({ meta }: Item) => {
      const source = meta?.[WAKE_META] as WakeSource | undefined
      return source?.kind === 'limit' && source.until === day
    }
    // It may stand in a conversation of today that another one followed.
    for (let n = agent.rewrites; n >= 0; n--) {
      const items = await deps.journal.read(journalId(agent.id, n)).catch(() => null)
      if (items === null) return
      if (items.some(isTold)) return void limited.set(agent.id, day)
      // A stop after a failure waits for the person at the end of the conversation, and is told
      // already: the next wake-up of the day says this.
      if (n === agent.branch && items.at(-1)?.kind === 'model_failed') return
      const opened = items[0]
      if (opened !== undefined && Date.parse(opened.at) < until.getTime() - DAY_MS) break
    }
    await step(agent, { ...wake.input, at: began.toISOString(), key: wake.key } as Input, wake)
    const written = await deps.journal.read(agent.id).catch(() => [])
    if (!written.some(isTold)) return
    limited.set(agent.id, day)
    await notify(agent, (items, say) => newsNotices(agent, items, began, say))
  }

  /**
   * Runs the queue while this process holds the claim. `blocked` when a wake-up stays queued
   * because the harness or the storage failed, so the queue waits for the next tick.
   */
  async function work(agentId: string): Promise<'idle' | 'blocked'> {
    /** Takes a wake-up out of the queue, a timer to come back at `until`; false when it could not. */
    const putOff = async ({ source, seq }: QueuedWake, until: Date) => {
      if (source.kind === 'timer' && !(await waitUntil(agentId, source, until))) return false
      await deps.store.dequeue(agentId, seq)
      if (source.kind === 'timer') deps.scheduled?.()
      return true
    }
    for (;;) {
      const found = await deps.store.conversation(agentId)
      if (!found.ok) return 'blocked'
      if (found.value === null) return 'idle'
      let agent = found.value
      // What waits stays queued until the person may again, as after a time Wica was down.
      if ((await mayWork(agentId)) !== true) return 'blocked'
      const stop = await deps.store.takeStop(agentId)
      if (stop.ok && stop.value !== null) {
        const at = deps.now().toISOString()
        await step(
          agent,
          { type: 'interrupt', at },
          { source: { kind: 'person' }, input: { type: 'interrupt' } },
        )
      }
      // A stopped agent keeps its queue until it is started again, and one in the trash until it
      // comes out.
      if (agent.stopped || agent.deletedAt !== null) return 'idle'
      const queue = await deps.store.queued(agentId)
      if (!queue.ok) return 'blocked'
      const next = queue.value[0]
      if (next === undefined) return 'idle'
      // A wake-up whose turn failed stays queued and runs again: it is counted once.
      const counted = `${agentId}:${next.seq}`
      const tomorrow = new Date((Math.floor(deps.now().getTime() / DAY_MS) + 1) * DAY_MS)
      if (countsAsWake(next) && !charged.has(counted)) {
        // What someone asked for, and wakes the agent later, counts in their day as they do.
        // So does whatever wakes an agent of theirs, for whoever has a daily count (ADR 0089).
        const left = await deps.countAnswer?.([
          ...(goesOnAlone(next) ? askersOf(next.source, agent.owner) : []),
          agent.owner,
        ])
        if (left?.ok === false) return 'blocked'
        if (left?.value === false) {
          if (!(await putOff(next, tomorrow))) return 'blocked'
          continue
        }
        const path = await budgetPath(deps.store, agent)
        if (!path.ok) return 'blocked'
        const taken = (await deps.quotas?.takeWake(path.value, deps.now())) ?? ok(undefined)
        if (!taken.ok) {
          if (taken.failure._tag !== 'WakeLimitReached') return 'blocked'
          if (!(await putOff(next, tomorrow))) return 'blocked'
          await tellLimit(agent, taken.failure.limit, tomorrow)
          continue
        }
        charged.add(counted)
      }
      if (deps.rewrite !== undefined && rewrites(agent, next)) {
        const rewritten = await deps.rewrite(agent, next.rewrite)
        if (!rewritten.ok) return 'blocked'
        agent = rewritten.value
      } else if (deps.begin !== undefined && beginsAnew(agent, next)) {
        // After a silence the agent fell asleep, and what wakes it begins a new conversation, as
        // does what first reaches it once it is born.
        const items = await deps.journal.read(agent.id).catch(() => null)
        if (items === null) return 'blocked'
        if (asleepAt(items, deps.now()) || (next.source.kind !== 'birth' && isBirthOver(items))) {
          const begun = await deps.begin(agent)
          if (!begun.ok) return 'blocked'
          agent = begun.value
        }
      }
      const handled = await turn(agent, next)
      // What it asked was answered, or it goes on after it had stopped.
      deps.notifier.settle(agent.owner)
      if (!handled) return 'blocked'
      charged.delete(counted)
    }
  }

  async function drain(agentId: string): Promise<void> {
    // This process already runs the agent: its loop takes what was just queued, and goes round once
    // more when it was about to end.
    if (draining.has(agentId)) {
      again.add(agentId)
      return
    }
    draining.add(agentId)
    try {
      for (;;) {
        again.delete(agentId)
        const claimed = await deps.store.claim(agentId, deps.holder, deps.now(), lease())
        if (!claimed.ok) return
        let outcome: 'idle' | 'blocked'
        try {
          outcome = await work(agentId)
        } finally {
          await deps.store.release(agentId, deps.holder)
        }
        if (outcome === 'blocked') return
        // A wake-up queued after the queue looked empty, and before the claim was released.
        const queue = await deps.store.queued(agentId)
        const found = await deps.store.conversation(agentId)
        // A wake-up queued while these were read: its drain found this loop and left it the work.
        if (again.has(agentId)) continue
        if (!queue.ok || queue.value.length === 0) return
        if (!found.ok || found.value === null || found.value.stopped) return
        if (found.value.deletedAt !== null) return
      }
    } finally {
      draining.delete(agentId)
      again.delete(agentId)
    }
  }

  return {
    async deliver(agentId, wake) {
      const queued = await deps.store.enqueue(agentId, wake, deps.now())
      if (!queued.ok) return false
      await drain(agentId)
      return true
    },
    drain,
    async stop(agentId, by) {
      await deps.store.requestStop(agentId, by)
      running.get(agentId)?.(by)
      await drain(agentId)
    },
    accessChanged: async (agentId) => looking.get(agentId)?.(),
  }
}

/**
 * Whether `wake` rewrites the agent's conversation before its turn (ADR 0033): a rewrite asked
 * while the conversation had as many rewrites as now, or a message to a conversation
 * whose tools changed.
 */
const rewrites = (agent: Conversation, wake: Wake) =>
  wake.rewrite !== undefined
    ? wake.rewrite.from === agent.rewrites
    : agent.toolsChanged && isOutsideMessage(wake)

/**
 * Whether `wake` may begin a new conversation of the agent's thread (ADR 0057): something said to
 * the agent, or a timer, never a rewrite, an answer to a call, or Wica's own work.
 */
const beginsAnew = (agent: Conversation, wake: Wake) =>
  agent.agent !== null &&
  wake.rewrite === undefined &&
  (wake.input.type === 'message' ||
    wake.input.type === 'agent_message' ||
    (wake.input.type === 'context' && wake.source.kind !== 'wica'))

const unexpectedEnd = {
  _tag: 'AdapterCrashed',
  port: 'harness',
  cause: 'the harness ended without a final state',
} as unknown as SendFailure
