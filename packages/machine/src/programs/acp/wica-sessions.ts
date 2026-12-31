// The editor's sessions over a server (ADR 0017): each session is a view on one conversation, of
// an agent or without one, which Wica runs. An input becomes Wica's matching action, and
// the events are read back from the conversation's stream until the conversation waits for the
// editor or for nothing.

import type { AcpSessions } from '@workers-intelligence-commons/acp'
import {
  type FinalState,
  type HarnessEvent,
  type Input,
  type Item,
  JournalFailed,
  InvalidInput,
  type Part,
  reachedTool,
  replay,
  type SendFailed,
  type State,
} from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import {
  type ClientFailure,
  type ConversationEntry,
  conversationStream,
  HIDDEN,
  isReasoningChannel,
  type WicaClient,
  type StreamEvent,
} from '@workers-intelligence-commons/wica-client'

/** Which Wica conversation each session the editor opened is a view on, kept between runs. */
export type SessionRecord = {
  get(sessionId: string): Promise<string | null>
  set(sessionId: string, agentId: string): Promise<void>
}

export type WicaSessionsOptions = {
  readonly client: WicaClient
  readonly record: SessionRecord
  /** A new session's identifier. */
  readonly newId: () => string
  /** The title of the conversation a new session opens, from the editor's working folder. */
  readonly title: (cwd: string) => string
  /** How long the conversation's stream may take to open before an input fails. */
  readonly followWithinMs: number
  /** Puts what the editor shows of a failure in the person's language; absent, it stays in English. */
  readonly inWords?: InWords
}

export type InWords = (line: string) => string

/** A failure of Wica's client as a sentence the editor shows the person. */
export function describe(failure: ClientFailure): string {
  if (failure._tag === 'NetworkFailed')
    return 'Wica could not be reached: check that the server runs and that this computer reaches it.'
  if (failure._tag === 'UnexpectedResponse')
    return `The server answered with status ${failure.status}, which is not an answer of Wica: it may be down, or a proxy in front of it may not reach it.`
  return 'reason' in failure && failure.reason
    ? `Wica refused: ${failure.reason}`
    : `Wica refused (${failure._tag}).`
}

const failed = (failure: ClientFailure, inWords: InWords): SendFailed => ({
  type: 'failed',
  failure: new JournalFailed({ message: inWords(describe(failure)) }),
})

const unfollowed = (why: string, inWords: InWords): SendFailed => ({
  type: 'failed',
  failure: new JournalFailed({ message: inWords(`The conversation cannot be followed: ${why}.`) }),
})

const textOf = (parts: readonly Part[]) =>
  parts.map((part) => (part.type === 'text' ? part.text : '')).join('')

/** The items of a stream's entries, in the conversation's order. */
const itemsOf = (entries: Iterable<unknown>): Item[] =>
  [...entries]
    .map((value) => value as ConversationEntry)
    .toSorted((a, b) => a.seq - b.seq)
    .map((entry) => entry.item)

/** What the editor says of a call it may not allow. */
const ANSWER_IN_WICA = 'Answer this one in Wica.'

/**
 * Whether a call waits for a permission the person gives in Wica alone: Wica hides from an editor
 * part of what the call would send, and the person must see everything they allow (ADR 0060).
 */
const answeredInWica = (call: State['calls'][number]) =>
  call.permission === 'pending' && JSON.stringify(call.input ?? null).includes(HIDDEN)

/**
 * Where the conversation stands for the editor: waiting for calls the editor settles (a pending
 * permission, an `ask_user` question), finished, including when what waits is answered in Wica,
 * or still working on Wica (`null`).
 */
export function finalOf(state: State): FinalState | null {
  if (state.items.at(-1)?.kind === 'interrupted') return { type: 'done' }
  const toolMode = state.opened?.toolMode ?? 'fixed'
  const open = state.calls.filter((call) => call.result === 'none')
  const forEditor = open.filter(
    (call) =>
      (call.permission === 'pending' && !answeredInWica(call)) ||
      (call.permission === 'allow' &&
        call.running &&
        reachedTool(call, toolMode).tool === ASK_USER_TOOL),
  )
  if (forEditor.length > 0) return { type: 'waiting', callIds: forEditor.map((c) => c.callId) }
  if (open.some(answeredInWica)) return { type: 'done' }
  if (state.needsAnswer) return null
  // Wica runs an awaited call, or is still checking a call's permission.
  if (open.some((call) => call.permission === 'unchecked' || call.mode === 'awaited')) return null
  if (state.failed) return { type: 'call_back' }
  return { type: 'done' }
}

/**
 * Events of a stream, waited for one at a time: `closed` once the reader left, `timeout` when
 * nothing came before the deadline, which leaves the queue as it was.
 */
function eventQueue() {
  const waiting: StreamEvent[] = []
  let closed = false
  let wake: (() => void) | null = null
  return {
    push(event: StreamEvent) {
      waiting.push(event)
      wake?.()
    },
    close() {
      closed = true
      wake?.()
    },
    async next(withinMs?: number): Promise<StreamEvent | 'closed' | 'timeout'> {
      let timedOut = false
      const timer =
        withinMs === undefined
          ? undefined
          : setTimeout(() => {
              timedOut = true
              wake?.()
            }, withinMs)
      try {
        for (;;) {
          if (waiting.length > 0 || closed || timedOut) break
          await new Promise<void>((resolve) => (wake = resolve))
        }
      } finally {
        clearTimeout(timer)
        wake = null
      }
      const event = waiting.shift()
      return event ?? (closed ? 'closed' : 'timeout')
    },
  }
}

type Queue = ReturnType<typeof eventQueue>

export function wicaSessions(options: WicaSessionsOptions): {
  readonly sessions: AcpSessions
  /**
   * Opens a session for the editor's working folder; its conversation starts with its first
   * input.
   */
  readonly newSession: (session: { cwd: string }) => string
} {
  const { client, record, inWords = (line) => line } = options
  /** Sessions opened in this run whose conversation Wica has not started yet. */
  const opening = new Map<string, { cwd: string; agentId?: Promise<string | ClientFailure> }>()

  /** The Wica conversation behind a session: its own, or an agent's the editor names. */
  async function agentOf(sessionId: string): Promise<string | ClientFailure> {
    const pending = opening.get(sessionId)
    if (pending === undefined) return (await record.get(sessionId)) ?? sessionId
    pending.agentId ??= (async () => {
      const started = await client.startConversation(options.title(pending.cwd))
      if (!started.ok) return started.failure
      await record.set(sessionId, started.value.id)
      return started.value.id
    })()
    const agentId = await pending.agentId
    if (typeof agentId === 'string') opening.delete(sessionId)
    else delete pending.agentId
    return agentId
  }

  /**
   * The journal the conversation shows now, which a rewrite by the person in another client
   * (ADR 0033) moves to a new one.
   */
  async function journalOf(agentId: string): Promise<string | ClientFailure> {
    const found = await client.conversationInfo(agentId)
    return found.ok ? found.value.journal : found.failure
  }

  async function items(agentId: string): Promise<Item[] | ClientFailure> {
    const journal = await journalOf(agentId)
    if (typeof journal !== 'string') return journal
    return itemsIn(journal)
  }

  async function itemsIn(journal: string): Promise<Item[] | ClientFailure> {
    const read = await client.read(conversationStream(journal), null)
    if (!read.ok) return read.failure
    const page = read.value
    return page.kind === 'reload'
      ? itemsOf(page.entries.map((entry) => entry.value))
      : itemsOf(page.changes.flatMap((change) => (change.op === 'put' ? [change.value] : [])))
  }

  /**
   * Does what the input asks on Wica. `skip` for what Wica's API cannot take and the
   * conversation can go without, such as the editor's working folder as deferred context.
   */
  async function act(
    agentId: string,
    input: Input,
    state: State,
  ): Promise<{ ok: true } | { ok: false; failure: ClientFailure } | 'skip' | SendFailed> {
    switch (input.type) {
      case 'message':
        return client.send(agentId, {
          parts: input.parts,
          ...(input.reasoning ? { reasoning: input.reasoning } : {}),
        })
      case 'permission':
        return client.decide(agentId, { callId: input.callId, decision: input.decision })
      case 'tool_outcome': {
        const call = state.calls.find((c) => c.callId === input.callId)
        const toolMode = state.opened?.toolMode ?? 'fixed'
        if (call === undefined || reachedTool(call, toolMode).tool !== ASK_USER_TOOL) {
          return {
            type: 'failed',
            failure: new InvalidInput({ message: 'Wica takes outcomes of questions only.' }),
          }
        }
        // Wica writes an answer as the person's words, which this text already is.
        return client.answer(agentId, {
          callId: input.callId,
          answer: { kind: 'text', text: textOf(input.output) },
        })
      }
      case 'interrupt':
        return client.interrupt(agentId)
      case 'resume':
        return client.resume(agentId)
      case 'context':
        if (input.defer === true) return 'skip'
        return {
          type: 'failed',
          failure: new InvalidInput({ message: 'Wica takes no context from an editor.' }),
        }
      default:
        return {
          type: 'failed',
          failure: new InvalidInput({ message: `Wica takes no ${input.type} from an editor.` }),
        }
    }
  }

  async function* run(
    sessionId: string,
    input: Input,
    queue: Queue,
  ): AsyncGenerator<HarnessEvent | SendFailed> {
    const agentId = await agentOf(sessionId)
    if (typeof agentId !== 'string') return yield failed(agentId, inWords)
    const journal = await journalOf(agentId)
    if (typeof journal !== 'string') return yield failed(journal, inWords)
    const before = await itemsIn(journal)
    if (!Array.isArray(before)) return yield failed(before, inWords)
    const state = replay(before)

    // The stream is followed before acting, so that no change made in between is missed, and the
    // text the model streams reaches the editor from the start.
    const listener = client.conversationStream(journal).listen((event) => queue.push(event))

    try {
      const early: StreamEvent[] = []
      const deadline = Date.now() + options.followWithinMs
      while (true) {
        const event = await queue.next(Math.max(0, deadline - Date.now()))
        if (event === 'closed') return
        if (event === 'timeout')
          return yield unfollowed('Wica did not open the stream in time', inWords)
        if (event.type === 'status' && event.status === 'forbidden')
          return yield unfollowed('Wica refused the stream', inWords)
        early.push(event)
        if (event.type === 'status' && event.status === 'live') break
      }
      const acted = await act(agentId, input, state)
      if (acted !== 'skip') {
        if ('type' in acted) return yield acted
        if (!acted.ok) return yield failed(acted.failure, inWords)
      }
      // Wica writes nothing for skipped context, nor for an interrupt of an idle agent.
      if (acted === 'skip' || input.type === 'interrupt') {
        return yield { type: 'final', final: finalOf(state) ?? { type: 'done' } }
      }

      const shown = new Set(before.map((item) => item.id))
      const streamed = new Map<string, number>()
      /** The text streamed since the last item, which the response's text item may end. */
      let sent = ''
      let entries = new Map<string, unknown>()
      while (true) {
        const event = early.shift() ?? (await queue.next())
        if (event === 'closed') return
        if (event === 'timeout') continue
        if (event.type === 'reset') entries = new Map(event.entries)
        else if (event.type === 'changes') {
          for (const change of event.changes) {
            if (change.op === 'put') entries.set(change.key, change.value)
            else entries.delete(change.key)
          }
        } else if (event.type === 'live') {
          for (const [channel, text] of event.live) {
            if (isReasoningChannel(channel)) continue
            const from = streamed.get(channel) ?? 0
            if (text.length > from) {
              yield { type: 'text_delta', text: text.slice(from) }
              sent += text.slice(from)
            }
            streamed.set(channel, text.length)
          }
          continue
        } else if (event.type === 'status' && event.status === 'forbidden') {
          // The follower holds nothing until it is asked again: the turn cannot be followed.
          return yield unfollowed('Wica stopped serving the stream', inWords)
        } else continue

        const now = itemsOf(entries.values())
        for (const item of now) {
          if (shown.has(item.id)) continue
          shown.add(item.id)
          // Wica ends the live text when the item lands, which may be before the last of it
          // streamed: the editor, which shows streamed text alone, gets the rest from the item.
          if (item.kind === 'text' && sent !== '' && item.text.startsWith(sent))
            if (item.text.length > sent.length)
              yield { type: 'text_delta', text: item.text.slice(sent.length) }
          if (item.kind !== 'text' && item.kind !== 'reasoning' && item.kind !== 'tool_call')
            sent = ''
          yield { type: 'item', item }
        }
        // Until Wica wrote what the input brought, the conversation is where it was.
        if (now.length <= before.length) continue
        const reached = replay(now)
        const final = finalOf(reached)
        if (final === null) continue
        if (reached.calls.some((call) => call.result === 'none' && answeredInWica(call)))
          yield { type: 'text_delta', text: inWords(ANSWER_IN_WICA) }
        return yield { type: 'final', final }
      }
    } finally {
      listener.close()
    }
  }

  /**
   * The events of one input. Leaving the loop early wakes the wait for the next change, so that
   * the iteration ends at once rather than at Wica's next change.
   */
  function send(sessionId: string, input: Input): AsyncIterable<HarnessEvent | SendFailed> {
    return {
      [Symbol.asyncIterator]() {
        const queue = eventQueue()
        const events = run(sessionId, input, queue)
        return {
          next: () => events.next(),
          return: async () => {
            queue.close()
            return events.return(undefined)
          },
        }
      },
    }
  }

  return {
    sessions: {
      send,
      async replay(sessionId) {
        const agentId = await agentOf(sessionId)
        if (typeof agentId !== 'string')
          return new JournalFailed({ message: inWords(describe(agentId)) })
        const found = await items(agentId)
        if (Array.isArray(found)) return replay(found)
        // A conversation the person cannot reach is, for the editor, a session that does not exist.
        if (found._tag === 'UnknownConversation' || found._tag === 'Forbidden') return replay([])
        return new JournalFailed({ message: inWords(describe(found)) })
      },
    },
    newSession: ({ cwd }) => {
      const sessionId = options.newId()
      opening.set(sessionId, { cwd })
      return sessionId
    },
  }
}
