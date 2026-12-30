// What a conversation shows, from its journal and the text the model writes now. Pure: the screen
// renders the entries, and the journal stays the only record.

import {
  type Item,
  type Part,
  reasoningChannel,
  replyChannel,
} from '@workers-intelligence-commons/wica-client'
import {
  calledTool,
  isCall,
  RUN_SCRIPT,
  REWRITE_META,
  STOPPED_BY_META,
  type Stopper,
  SAID_IN_CHANNEL_META,
  WAIT_QUESTION,
  type WaitQuestion,
} from '@workers-intelligence-commons/wica-client/api'
import { type FromAnother, fromAnother } from '@workers-intelligence-commons/wica-client/said'
import { ASK_USER_TOOL, type AskUserInput } from '@workers-intelligence-commons/question-tools'
import { say } from '../language/i18n.ts'
import { ASK_ANOTHER, type Awaited, awaitedIn, GIVE_TASK } from './another.ts'
import { pagesIn, type ShownPage } from '../pages/pages.ts'
import { type RanCall, ranCallsOf } from './ran.ts'
import { toolDoing } from './tool-label.ts'

/**
 * Where a call stands. The harness runs the calls of a response one after another, so one at most
 * is `running` and those after it are `next`. A call is `elsewhere` once its answer comes from
 * another Wicamarade, or later from the background. `stopped`: the person stopped it.
 */
export type CallState = 'running' | 'next' | 'elsewhere' | 'stopped' | 'done' | 'error'

export type Entry =
  /** A message of a person: `by`, or whoever the conversation belongs to when it says nobody. */
  | {
      readonly type: 'person'
      readonly key: string
      readonly text: string
      readonly files: Part[]
      readonly by?: string
      /** What they were called then. */
      readonly byName?: string
    }
  /** A message from another agent: a task, a question or a word, without the lines for the model. */
  | {
      readonly type: 'agent'
      readonly key: string
      /** The conversation of the agent that sent it. */
      readonly from: string
      readonly kind: FromAnother['kind']
      readonly text: string
    }
  /**
   * What the model thought before it answered, as its provider gave it in words; `streaming` while
   * it still thinks it. Its key is the same before and after the journal holds it.
   */
  | {
      readonly type: 'reasoning'
      readonly key: string
      readonly text: string
      readonly streaming: boolean
      /** Who stopped the reply this thought ended, once the journal says so (ADR 0060). */
      readonly stopped?: Stopper
    }
  /** What the agent wrote; `streaming` while the model still writes it. */
  | {
      readonly type: 'assistant'
      readonly key: string
      readonly text: string
      readonly streaming: boolean
      /** Who stopped the reply this text ended, once the journal says so (ADR 0060). */
      readonly stopped?: Stopper
    }
  /**
   * What Wica put in the conversation other than the person's words: a wake-up by a timer, a
   * webhook or a server, or the note that an agent's conversation goes on from another.
   */
  | {
      readonly type: 'wake'
      readonly key: string
      readonly text: string
      /** For the note of the calls that ran before a rewrite: the calls it lists (ADR 0033). */
      readonly ran?: readonly RanCall[]
      /** What a new Wicamarade was made with, written for it and not for the person. */
      readonly birth?: true
    }
  | {
      readonly type: 'tool'
      readonly key: string
      readonly callId: string
      /** When the call was made, an ISO 8601 date. */
      readonly at: string
      readonly tool: string
      readonly input: unknown
      readonly state: CallState
      /** Who refused the call, `null` when nobody did. */
      readonly refusedBy: 'person' | 'permissions' | 'words' | null
      readonly output: Part[] | null
    }
  /** A call that waits for the person to allow it. */
  | {
      readonly type: 'approval'
      readonly key: string
      readonly callId: string
      readonly tool: string
      readonly input: unknown
    }
  /** A question of the agent that waits for the person's answer. */
  | {
      readonly type: 'question'
      readonly key: string
      readonly callId: string
      readonly input: AskUserInput
    }
  /** A question an MCP server asked the person while one of its tools ran. */
  | {
      readonly type: 'server-question'
      readonly key: string
      readonly callId: string
      readonly question: ServerQuestion
    }
  /** A call of one of Wica's services that waits for the person's sign-in, key or agreement. */
  | {
      readonly type: 'wait'
      readonly key: string
      readonly callId: string
      readonly tool: string
      readonly input: unknown
      readonly wait: WaitQuestion['wait']
    }
  /** The person's answer to a question of the agent, as the agent read it. */
  | {
      readonly type: 'answered'
      readonly key: string
      readonly question: string
      readonly text: string
    }
  | { readonly type: 'failure'; readonly key: string; readonly text: string }
  /** The conversation was stopped while a step ran; `stopped` says who stopped it. */
  | { readonly type: 'interrupted'; readonly key: string; readonly stopped: Stopper }
  | { readonly type: 'compacted'; readonly key: string }

/** One request of an MCP server to the person: a form to fill, or a page to open. */
export type ServerRequest = { readonly message: string } & (
  | { readonly mode: 'form'; readonly schema: Record<string, unknown> }
  | { readonly mode: 'url'; readonly url: string }
)

/**
 * What a call to an MCP tool asks the person (MCP elicitation), as the SDK writes it in the
 * `tool_question` item: several requests at once, each answered under its key.
 */
export type ServerQuestion = {
  readonly type: 'mcp_elicitation'
  readonly server: string
  readonly tool: string
  readonly requests: Readonly<Record<string, ServerRequest>>
}

const isServerQuestion = (question: unknown): question is ServerQuestion =>
  typeof question === 'object' &&
  question !== null &&
  (question as { type?: unknown }).type === 'mcp_elicitation'

const isWait = (question: unknown): question is WaitQuestion =>
  typeof question === 'object' &&
  question !== null &&
  (question as { type?: unknown }).type === WAIT_QUESTION

/** Whether the person answered this permission with a sentence instead of a button (ADR 0056). */
const answeredInWords = (decision: Item): boolean =>
  (decision.meta?.['wake'] as { sentence?: unknown } | undefined)?.sentence === true

/** The entries that wait for the person, wherever they show. */
export type Request = Extract<Entry, { type: 'approval' | 'question' | 'server-question' | 'wait' }>

export const isRequest = (entry: Entry): entry is Request =>
  entry.type === 'approval' ||
  entry.type === 'question' ||
  entry.type === 'server-question' ||
  entry.type === 'wait'

/**
 * The messages of the person stored after a request that still waits, by key. The Wicamarade reads
 * none of them before the person answers that request, so each is told so (ADR 0060: a request is
 * never folded, and nothing is lost without a word).
 */
export function heldBehindRequest(entries: readonly Entry[]): ReadonlySet<string> {
  const held = new Set<string>()
  let waits = false
  for (const entry of entries) {
    if (isRequest(entry)) waits = true
    else if (waits && entry.type === 'person') held.add(entry.key)
  }
  return held
}

export type ConversationView = {
  readonly entries: readonly Entry[]
  /** Whether the agent works now, so the person may stop it. */
  readonly working: boolean
  /** Whether a call waits for the person: an approval or a question. */
  readonly waiting: boolean
  /**
   * What the agent does now, as the live line says it ("Searching your conversations…"); `null`
   * while it does not work.
   */
  readonly doing: string | null
  /** Those whose answer the agent waits for, while it has nothing else to do. */
  readonly awaited: readonly Awaited[]
  /** Whether the agent stopped on a failure that a resume can lift. */
  readonly resumable: boolean
  /** The pages Wica did not write that its calls showed, by call (ADR 0059). */
  readonly pages: ReadonlyMap<string, ShownPage>
}

const textOf = (parts: readonly Part[]) =>
  parts
    .flatMap((p) => (p.type === 'text' ? [p.text] : []))
    .join('\n')
    .trim()

/** What woke the Wicamarade, as Wica recorded it on the item. */
const wokenBy = (item: Item) =>
  (
    item.meta as
      | { wake?: { kind?: string; server?: string; answer?: string; limit?: number } }
      | undefined
  )?.wake

/** The words a wake-up shows, by its source as Wica recorded it on the item. */
function wakeText(item: Item, parts: readonly Part[]): string {
  const source = wokenBy(item)
  switch (source?.kind) {
    case 'timer':
      return say('conversation:wokenTimer', { words: textOf(parts) })
    case 'check':
      // The first line names the check for the Wicamarade; the rest is what its script says.
      return source.answer === 'yes'
        ? say('conversation:wokenCheck', {
            words: textOf(parts).split('\n').slice(1).join('\n'),
          })
        : source.answer === 'unknown'
          ? say('conversation:wokenCheckCut')
          : say('conversation:wokenCheckBroken')
    case 'webhook':
      return say('conversation:wokenService')
    case 'mcp':
      return say('conversation:wokenServer', {
        server: source.server ?? say('conversation:aServer'),
      })
    case 'page':
      // The first line tells the Wicamarade where the words come from; the rest is the page's.
      return say('conversation:pageSent', { words: textOf(parts).split('\n').slice(1).join('\n') })
    case 'limit':
      return say('conversation:wokenTooMuch', { count: source.limit ?? 0 })
    case 'background':
      return say('conversation:wokenBackground')
    case 'birth':
      // A Wicamarade born earlier has a first part that tells it so, before what it was made with.
      return say('conversation:madeToKnow', {
        words: textOf(parts.length > 1 ? parts.slice(1) : parts),
      })
    default:
      return textOf(parts)
  }
}

/** The longest answer a story repeats once it is over. */
const ANSWER_SHOWN = 160

/** How the call `callId` was answered, as the conversation keeps it. */
export function answeredWords(items: readonly Item[], callId: string): string {
  const own = items.filter((item) => 'callId' in item && item.callId === callId)
  const call = own.find(isCall)
  if (call !== undefined && call.tool === ASK_USER_TOOL) {
    const result = own.find((item) => item.kind === 'tool_result')
    const text = result?.kind === 'tool_result' ? textOf(result.output) : ''
    if (text === '') return say('conversation:answered')
    return say('conversation:answeredWith', {
      answer: text.length > ANSWER_SHOWN ? `${text.slice(0, ANSWER_SHOWN).trimEnd()}…` : text,
    })
  }
  const decided = own.findLast((item) => item.kind === 'permission')
  // A question a tool asked while it ran comes after its permission, and its answer is a form.
  if (decided?.kind !== 'permission' || own.some((item) => item.kind === 'tool_question'))
    return say('conversation:answered')
  // A sentence is kept as a refusal the Wicamarade reads (ADR 0096), whatever it says.
  if ((decided.meta?.['wake'] as { sentence?: true } | undefined)?.sentence === true)
    return say('conversation:wroteInstead')
  return decided.answer === 'allow'
    ? say('conversation:youAllowed')
    : decided.answer === 'deny'
      ? say('conversation:youRefused')
      : say('conversation:answered')
}

/** What an interrupt writes as the result of each call it stops, just before its own item. */
// no translation: Wica writes it in the conversation, and it is compared here.
const STOPPED = 'Interrupted.'

/** The calls an interrupt stopped. */
function stoppedCalls(items: readonly Item[]): ReadonlySet<string> {
  const stopped = new Set<string>()
  items.forEach((item, i) => {
    if (item.kind !== 'interrupted') return
    for (let at = i - 1; at >= 0; at--) {
      const before = items[at]!
      if (before.kind !== 'tool_result') return
      if (before.isError === true && textOf(before.output) === STOPPED) stopped.add(before.callId)
    }
  })
  return stopped
}

/** The items that give the agent something new to do, after which an older call runs no more. */
const isInput = (item: Item) =>
  item.kind === 'message' ||
  item.kind === 'agent_message' ||
  (item.kind === 'context' && item.role === 'user' && item.defer !== true)

/** Where each call stands; one that waits for the person, or was refused, is not here. */
function callsOf(items: readonly Item[]): ReadonlyMap<string, CallState> {
  const states = new Map<string, CallState>()
  const tools = new Map<string, string>()
  const settled = new Set<string>()
  /** The calls scripts made, each with the call of its script. */
  const scripts = new Map<string, string>()
  for (const item of items) {
    switch (item.kind) {
      case 'tool_call':
      case 'function_call':
        if (item.kind === 'function_call') scripts.set(item.callId, item.within)
        tools.set(item.callId, calledTool(item.tool, item.input).tool)
        if (item.tool !== ASK_USER_TOOL) states.set(item.callId, 'next')
        break
      case 'permission':
        if (item.answer === 'allow') states.set(item.callId, 'next')
        else states.delete(item.callId)
        break
      case 'tool_running':
        if (OF_OTHERS.has(tools.get(item.callId) ?? '')) states.set(item.callId, 'elsewhere')
        break
      case 'tool_question':
        states.delete(item.callId)
        break
      case 'tool_answer':
        states.set(item.callId, 'next')
        break
      case 'tool_result':
      case 'tool_outcome':
        // The receipt of a background call says that it started, and its outcome comes later.
        if (item.kind === 'tool_result' && item.receipt === true) {
          if (!settled.has(item.callId)) states.set(item.callId, 'elsewhere')
        } else {
          settled.add(item.callId)
          states.set(item.callId, item.isError === true ? 'error' : 'done')
        }
        break
      default:
    }
  }
  for (const callId of stoppedCalls(items)) states.set(callId, 'stopped')
  const lastInput = items.findLastIndex(isInput)
  const isNext = (callId: string) => states.get(callId) === 'next'
  const running = items.find(
    (item, i) => item.kind === 'tool_call' && i > lastInput && isNext(item.callId),
  )
  if (running?.kind === 'tool_call') states.set(running.callId, 'running')
  // A script waits for its calls, which run one after another.
  for (const [callId, state] of states) {
    if (state !== 'running' && !(state === 'elsewhere' && tools.get(callId) === RUN_SCRIPT))
      continue
    const open = [...scripts].flatMap(([made, script]) =>
      script === callId && !settled.has(made) && states.get(made) !== 'stopped' ? [made] : [],
    )
    const first = open.find(isNext)
    if (first !== undefined) states.set(first, 'running')
    else if (open.length > 0) states.set(callId, 'elsewhere')
  }
  return states
}
/** The tools whose call waits for another Wicamarade once it reached it. */
const OF_OTHERS = new Set([GIVE_TASK, ASK_ANOTHER])

/**
 * The entries of a conversation, in journal order, with the thought and the text being written
 * placed after the item they follow. A reply that was stopped is in the journal, its last item
 * marked.
 */
export function conversationView(
  items: readonly Item[],
  live: ReadonlyMap<string, string>,
): ConversationView {
  const calls = callsOf(items)
  const results = new Map<string, { output: Part[] }>()
  const permissions = new Map<string, Extract<Item, { kind: 'permission' }>>()
  /** The questions a tool asked that wait for their answer, by call. */
  const asking = new Map<string, unknown>()
  for (const item of items) {
    if (item.kind === 'permission') permissions.set(item.callId, item)
    else if (item.kind === 'tool_question') asking.set(item.callId, item.question)
    else if (item.kind === 'tool_answer') asking.delete(item.callId)
    // The outcome of a background call replaces its receipt.
    else if (item.kind === 'tool_result' || item.kind === 'tool_outcome')
      results.set(item.callId, { output: item.output })
  }

  const entries: Entry[] = []
  // Once the journal holds how a model call ended, it holds what the call wrote: its live text,
  // which only ends later, would say it twice.
  const lastWritten = items.findLastIndex((item) => WRITTEN.has(item.kind))
  const placeLive = (after: string | null, index: number) => {
    if (index < lastWritten) return
    const text = live.get(replyChannel(after ?? undefined))
    const thought = live.get(reasoningChannel(after ?? undefined))?.trim()
    // The thought is over once the model writes its reply.
    if (thought)
      entries.push({ type: 'reasoning', key: thoughtKey(after), text: thought, streaming: !text })
    if (text) entries.push({ type: 'assistant', key: `live:${after}`, text, streaming: true })
  }
  placeLive(null, -1)
  let before: string | null = null
  for (const [i, item] of items.entries()) {
    const entry = entryOf(item, before, results, permissions, asking, calls)
    before = item.id
    if (entry) entries.push(entry)
    // An answered question stays in the conversation, with what the person chose.
    if (entry?.type === 'tool' && entry.tool === ASK_USER_TOOL && entry.state === 'done') {
      const text = textOf(entry.output ?? []).trim()
      const question = (entry.input as { question?: unknown } | null)?.question
      if (text !== '')
        entries.push({
          type: 'answered',
          key: `${entry.key}:answered`,
          question: typeof question === 'string' ? question : '',
          text,
        })
    }
    placeLive(item.id, i)
  }

  const waiting = entries.some(isRequest)
  const last = items.at(-1)
  // The last one is the call a script made, when one runs with its script.
  const running = entries.findLast((e) => e.type === 'tool' && e.state === 'running')
  const awaited = awaitedIn(items)
  // With nothing left to run, the turn goes on once the person or the other Wicamarade answers.
  const working =
    live.size > 0 ||
    running !== undefined ||
    (!waiting && !awaited.some((a) => a.holds) && last !== undefined && startsWork(last))
  return {
    entries,
    working,
    waiting,
    doing: working
      ? doingOf(
          running,
          entries.some((e) => e.type === 'assistant' && e.streaming),
        )
      : null,
    awaited: working ? [] : awaited,
    resumable: last?.kind === 'model_failed',
    pages: pagesIn(items),
  }
}

/** Who stopped the reply that `item` ends, when it ends one the journal marks as stopped. */
const stoppedBy = (item: Item): { readonly stopped?: Stopper } =>
  'stopped' in item && item.stopped === true
    ? { stopped: (item.meta?.[STOPPED_BY_META] as Stopper | undefined) ?? { kind: 'person' } }
    : {}

/** The items a model call leaves, whether it ended, failed or was stopped. */
const WRITTEN = new Set<Item['kind']>([
  'text',
  'reasoning',
  'tool_call',
  'model_failed',
  'interrupted',
])

/**
 * What the agent does now: the tool it runs, the reply it writes, or its thinking before either.
 */
function doingOf(running: Entry | undefined, writing: boolean): string {
  if (writing) return say('steps:writingReply')
  if (running?.type !== 'tool') return say('steps:thinking')
  return say('steps:live', { doing: toolDoing(running.tool, running.input) })
}

type Someone = { readonly personId: string; readonly name: string }
/** Who wrote an item when it is a person other than the one whose journal it is in. */
const someoneOf = (item: Item): Someone | undefined =>
  (item.meta?.['wake'] as { readonly someone?: Someone } | undefined)?.someone
export const writerOf = (item: Item): string | undefined => someoneOf(item)?.personId

/** The key of the thought that follows the item `after`, whether it is stored or still written. */
const thoughtKey = (after: string | null) => `thought:${after ?? 'start'}`

function entryOf(
  item: Item,
  before: string | null,
  results: ReadonlyMap<string, { output: Part[] }>,
  permissions: ReadonlyMap<string, Extract<Item, { kind: 'permission' }>>,
  asking: ReadonlyMap<string, unknown>,
  calls: ReadonlyMap<string, CallState>,
): Entry | null {
  const key = item.id
  switch (item.kind) {
    case 'message':
      return {
        type: 'person',
        key,
        text: textOf(item.parts),
        files: item.parts.filter((p) => p.type === 'file'),
      }
    case 'agent_message': {
      const by = someoneOf(item)
      if (by !== undefined)
        return {
          type: 'person',
          key,
          by: by.personId,
          byName: by.name,
          text: textOf(item.parts),
          files: item.parts.filter((p) => p.type === 'file'),
        }
      return {
        type: 'agent',
        key,
        from: item.agent,
        ...fromAnother(textOf(item.parts)),
      }
    }
    case 'context': {
      // A rewrite opens its new journal with a note for the model alone; its note of the tool
      // calls that ran before the change is the person's to read too (ADR 0033).
      const rewrite = item.meta?.[REWRITE_META]
      if (rewrite === 'opening') return null
      if (rewrite === 'ran')
        return {
          type: 'wake',
          key,
          text: say('conversation:ranBeforeChange'),
          ran: ranCallsOf(textOf(item.parts)),
        }
      // What lets the house crab open its conversation is said to the model alone.
      if ((item.meta?.['wake'] as { unseen?: boolean } | undefined)?.unseen === true) return null
      // A deferred context, such as the note that an agent's conversation goes on from another,
      // waits for the next model call, and the person sees it in place.
      return item.role === 'user'
        ? {
            type: 'wake',
            key,
            text: wakeText(item, item.parts),
            ...(wokenBy(item)?.kind === 'birth' ? { birth: true } : {}),
          }
        : null
    }
    case 'reasoning':
      return item.text?.trim()
        ? {
            type: 'reasoning',
            key: thoughtKey(before),
            text: item.text.trim(),
            streaming: false,
            ...stoppedBy(item),
          }
        : null
    case 'text':
      return item.text.trim() === ''
        ? null
        : { type: 'assistant', key, text: item.text, streaming: false, ...stoppedBy(item) }
    case 'tool_call':
    case 'function_call': {
      const result = results.get(item.callId)
      // A tool of Wica shows as itself, whichever way the agent reached it.
      const { tool, input } = calledTool(item.tool, item.input)
      const decision = permissions.get(item.callId)
      const permission = decision?.answer
      if (!result && item.tool === ASK_USER_TOOL && permission !== 'deny')
        return { type: 'question', key, callId: item.callId, input: item.input as AskUserInput }
      const question = asking.get(item.callId)
      if (!result && isServerQuestion(question))
        return { type: 'server-question', key, callId: item.callId, question }
      if (!result && isWait(question))
        return { type: 'wait', key, callId: item.callId, tool, input, wait: question.wait }
      if (!result && permission === 'pending')
        return { type: 'approval', key, callId: item.callId, tool, input }
      return {
        type: 'tool',
        key,
        callId: item.callId,
        at: item.at,
        tool,
        input,
        state: calls.get(item.callId) ?? 'error',
        refusedBy:
          decision?.answer !== 'deny'
            ? null
            : decision.decidedBy !== 'person'
              ? 'permissions'
              : answeredInWords(decision)
                ? 'words'
                : 'person',
        output: result?.output ?? null,
      }
    }
    case 'model_failed':
      return { type: 'failure', key, text: item.error }
    case 'interrupted':
      return {
        type: 'interrupted',
        key,
        stopped: (item.meta?.[STOPPED_BY_META] as Stopper | undefined) ?? { kind: 'person' },
      }
    case 'compacted':
      return { type: 'compacted', key }
    default:
      return null
  }
}

/** Whether the agent goes on working after this item, until the model answers. */
function startsWork(item: Item): boolean {
  switch (item.kind) {
    case 'agent_message':
      // In a channel, a Wicamarade's message is its reply, which ends its work (ADR 0057).
      return item.meta?.[SAID_IN_CHANNEL_META] === undefined
    case 'message':
    case 'resumed':
    case 'tool_result':
    case 'tool_outcome':
    // The call that asked runs again with the answer.
    case 'tool_answer':
      return true
    // A reply the person stopped at its thought is over.
    case 'reasoning':
      return item.stopped !== true
    case 'context':
      return item.defer !== true
    case 'tool_call':
    case 'function_call':
    case 'script_started':
    // The calls the script just made are looked at next.
    case 'script_paused':
      return true
    case 'permission':
      // A decision the harness acts on.
      return item.answer !== 'pending'
    default:
      return false
  }
}
