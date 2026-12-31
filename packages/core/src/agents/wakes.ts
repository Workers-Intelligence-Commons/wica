// What each source of a wake-up hands the harness, and how the journal item of a wake-up names its
// source. Pure.

import type { Input, Item, Meta, Part, Trust } from '@workers-intelligence-commons/harness'
import { union } from '../authz/port.ts'
import { quoted } from '../services/port.ts'
import type {
  Check,
  CheckAnswer,
  Editing,
  QueuedWake,
  Saw,
  Sender,
  SendOptions,
  Timer,
  Wake,
  WakeSource,
} from './port.ts'

/** What a source keeps of who asked for it, when it was not the owner (ADR 0082). */
const askedBy = (people: readonly (string | null)[] | undefined) => {
  const known = (people ?? []).filter((id) => id !== null)
  return known.length === 0 ? {} : { askedBy: known }
}

/** What a source keeps of who only wrote what it was made from. */
const readFrom = (people: readonly string[] | undefined) =>
  people?.length ? { readFrom: people } : {}

const text = (value: string): Part[] => [{ type: 'text', text: value }]

/** The trust of what `from` writes: only the person's own words are the owner's. */
export const trustOf = (from: Sender): Trust =>
  from.kind === 'agent' ? from.trust : from.kind === 'editor' ? 'owner' : 'known'

/** Where what `from` does comes from, the person in the interface when absent. */
export function sourceOf(from: Sender | undefined): WakeSource {
  switch (from?.kind) {
    case 'agent':
      return {
        kind: 'agent',
        agentId: from.agentId,
        ...askedBy(from.askedBy),
        ...readFrom(from.readFrom),
      }
    case 'program':
      return { kind: 'program', name: from.name }
    case 'editor':
      return { kind: 'person', editor: true }
    case 'someone':
      return { kind: 'person', someone: { personId: from.personId, name: from.name } }
    default:
      return { kind: 'person' }
  }
}

/** What a program is called where the agent or a person reads who wrote. */
const programLabel = (name: string | null) =>
  name === null ? 'program without a name' : `program ${quoted(name)}`

/** A message of the person, or of the agent, the program or the other person that sends it. */
export function messageWake(parts: Part[], options: SendOptions = {}): Wake {
  const { reasoning, actionId, model, from } = options
  const others = askedBy(options.askedBy)
  const key = actionId === undefined ? {} : { key: `message:${actionId}` }
  if (from?.kind === 'agent')
    return {
      source: sourceOf(from),
      input: { type: 'agent_message', agent: from.agentId, trust: from.trust, parts },
      ...key,
    }
  const chosen = {
    ...(actionId === undefined ? {} : { actionId }),
    ...(model === undefined ? {} : { model }),
  }
  if (from?.kind === 'program' || from?.kind === 'someone')
    return {
      // The harness gives a level of reasoning to the person's messages only, so the source keeps it.
      source: {
        ...sourceOf(from),
        ...others,
        ...chosen,
        ...(reasoning ? { reasoning } : {}),
      },
      input: {
        type: 'agent_message',
        // Their name on one line, so that nothing in it reads as words of Wica.
        agent: from.kind === 'program' ? programLabel(from.name) : quoted(from.name).slice(1, -1),
        trust: trustOf(from),
        parts,
      },
      ...key,
    }
  return {
    source: { ...sourceOf(from), ...others, ...chosen } as WakeSource,
    input: { type: 'message', parts, ...(reasoning ? { reasoning } : {}) },
    ...key,
  }
}

/**
 * The one run of an agent at its birth, with the context it was made with, whose trust is its
 * maker's: the person's own words, or those of an agent or a program.
 */
export const birthWake = (agentId: string, context: string, trust: Trust): Wake => ({
  source: { kind: 'birth' },
  input: { type: 'context', role: 'user', trust, parts: text(context) },
  key: `birth:${agentId}`,
})

/** The source an item of a conversation keeps of the wake-up that wrote it. */
export const wakeSourceOf = (item: Item): WakeSource | undefined =>
  item.meta?.[WAKE_META] as WakeSource | undefined

/** Whether someone sent `item` to the agent: the person, a program or another agent. */
export const isSent = (item: Item) => item.kind === 'message' || item.kind === 'agent_message'

/**
 * Whether the conversation is open in an editor: the person wrote there last, so what its agent
 * asks since is asked in front of them.
 */
export function openInEditor(items: readonly Item[]): boolean {
  const last = items.findLast(isSent)
  const source = last === undefined ? undefined : wakeSourceOf(last)
  return source?.kind === 'person' && source.editor === true
}

/** Whether `by` may edit the message, or have its answer made again: it is theirs, or they manage. */
export function mayEdit(item: Item, by: Editing | undefined): boolean {
  if (by === undefined || by.manages) return true
  const source = wakeSourceOf(item)
  return source?.kind === 'person' && source.someone?.personId === by.personId
}

/**
 * The same message again, from whoever sent it first, under what `options` chooses for it now. It is
 * asked by whoever has it sent again too, so nobody gets more from it than from their own words.
 */
export function sentAgain(
  item: Item,
  options: Omit<SendOptions, 'from'>,
  by?: Editing,
): Wake | null {
  const wake = again(item, options)
  return wake === null || by === undefined
    ? wake
    : {
        ...wake,
        source: { ...wake.source, askedBy: union(wake.source.askedBy ?? [], [by.personId]) },
      }
}

function again(item: Item, options: Omit<SendOptions, 'from'>): Wake | null {
  const source = wakeSourceOf(item)
  if (item.kind === 'message')
    return messageWake(item.parts, { ...options, askedBy: source?.askedBy })
  if (item.kind !== 'agent_message') return null
  if (source?.kind === 'program')
    return messageWake(item.parts, {
      ...options,
      reasoning: options.reasoning ?? source.reasoning,
      from: { kind: 'program', name: source.name },
    })
  if (source?.kind === 'person' && source.someone !== undefined)
    return messageWake(item.parts, {
      ...options,
      reasoning: options.reasoning ?? source.reasoning,
      from: { kind: 'someone', ...source.someone },
      askedBy: source.askedBy,
    })
  return messageWake(item.parts, {
    ...options,
    from: {
      kind: 'agent',
      agentId: item.agent,
      trust: item.trust === 'untrusted' ? 'untrusted' : 'known',
      ...askedBy(source?.askedBy),
      ...readFrom(source?.readFrom),
    },
  })
}

export function permissionDecision(
  callId: string,
  decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
  inWords?: { readonly saw?: Saw },
): Wake {
  return {
    source: { kind: 'person', ...(inWords ? { sentence: true as const, ...inWords } : {}) },
    input: { type: 'permission', callId, decision, decidedBy: 'person' },
  }
}

/** A timer that fired at `due`, with the earlier firings it missed. */
export function timerWake(timer: Timer, due: Date, missed: number): Wake {
  const late =
    missed > 0 ? ` It was due at ${due.toISOString()} and missed ${missed} earlier times.` : ''
  return {
    source: {
      kind: 'timer',
      timerId: timer.id,
      setBy: timer.setBy,
      due: due.toISOString(),
      missed,
      ...(timer.everyMs === null ? { once: timer.note } : {}),
      ...askedBy([timer.askedBy]),
    },
    // A timer an agent, a program or someone else set carries their words, never the owner's.
    input: {
      type: 'context',
      role: 'user',
      trust: timer.setBy === 'person' && timer.askedBy === null ? 'owner' : 'known',
      parts: text(`Timer ${timer.id} fired: ${timer.note}.${late}`),
    },
    key: `timer:${timer.id}:${due.toISOString()}`,
  }
}

/** A check that answered yes, or that stopped after its failures and needs its agent (ADR 0076). */
export function checkWake(
  check: Check,
  runId: string,
  last: CheckAnswer,
  trust: 'known' | 'untrusted',
  /** Whether it stopped, and the tools whose call was cut short in this run. */
  { stops, unknown }: { readonly stops: boolean; readonly unknown: readonly string[] },
  /** Who wrote what its script read in this run. */
  writers: readonly string[] = [],
): Wake {
  const { id, note, script } = check
  const answer = stops ? 'failed' : unknown.length > 0 ? 'unknown' : 'yes'
  const said = last.text ?? ''
  const cut =
    unknown.length === 0
      ? ''
      : `Your check ${id} (${note}) was cut short while it called ${unknown.join(', ')}, and the call was not made again. Nobody knows whether it acted: look, and make it yourself only if it did not.\n\n`
  return {
    source: {
      kind: 'check',
      checkId: id,
      answer,
      ...askedBy([check.askedBy]),
      ...readFrom(writers),
    },
    input: {
      type: 'context',
      role: 'user',
      trust,
      parts: text(
        answer === 'yes'
          ? `Your check ${id} (${note}) answered yes:\n${said}`
          : answer === 'unknown'
            ? `${cut}The check goes on at its next time. This run ${last.answer === 'yes' ? `answered yes:\n${said}` : last.answer === 'no' ? 'answered no.' : `ended with:\n${said}`}`
            : `${cut}Your check ${id} (${note}) stopped, so nothing watches this for you now. Its last run ended with:\n${said}\n\nIf it is still needed and the script can be repaired, call set_check with the repaired script and "replaces": "${id}". Otherwise remove it with cancel_timer. Its script is:\n${script}`,
      ),
    },
    key: `check:${id}:${runId}`,
  }
}

/** What the agent reads once it reached its daily limit of wake-ups, at its next model call. */
export const limitWake = (limit: number, until: Date): Wake => ({
  source: { kind: 'limit', limit, until: until.toISOString() },
  input: {
    type: 'context',
    role: 'user',
    trust: 'owner',
    defer: true,
    parts: text(
      `You reached your limit of ${limit} wake-ups a day. Your timers that come due before ${until.toISOString()} fire then, once each, and nothing else wakes you until then except your person writing. When a timer fires late because of this, say so if the hour mattered.`,
    ),
  },
  key: `limit:${until.toISOString()}`,
})

export const deadlineWake = (at: Date): Wake => ({
  source: { kind: 'deadline' },
  input: { type: 'timeout' },
  key: `deadline:${at.toISOString()}`,
})

/** A request to the agent's webhook address: anyone who knows the address may send it. */
export const webhookWake = (body: string, requestId: string): Wake => ({
  source: { kind: 'webhook' },
  input: {
    type: 'context',
    role: 'user',
    trust: 'untrusted',
    parts: text(`A request reached your webhook address:\n${body}`),
  },
  key: `webhook:${requestId}`,
})

export const mcpWake = (server: string, body: string, notificationId: string): Wake => ({
  source: { kind: 'mcp', server },
  input: {
    type: 'context',
    role: 'user',
    trust: 'untrusted',
    parts: text(`The MCP server ${server} sent a notification:\n${body}`),
  },
  key: `mcp:${server}:${notificationId}`,
})

/**
 * A message of a page the agent showed (ADR 0059). Wica did not write the page, so its words are
 * not the person's, even though the person acted in it to send them. `kept` is the name of a page
 * kept on a shelf (ADR 0073), `by` who acted in it or had it shown, when it was not the owner, and
 * `from` who only wrote what it was made from.
 */
export const pageWake = (
  callId: string,
  body: string,
  key: string,
  {
    kept,
    by,
    from,
  }: {
    readonly kept?: string | undefined
    readonly by?: readonly string[]
    readonly from?: readonly string[]
  } = {},
): Wake => ({
  source: { kind: 'page', callId, ...askedBy(by), ...readFrom(from) },
  input: {
    type: 'context',
    role: 'user',
    trust: 'untrusted',
    parts: text(
      `${
        kept === undefined
          ? `The page you showed with the call ${callId}`
          : `The page ${quoted(kept)} of yours, kept on the shelf,`
      } sends this, as the person acted in it:\n${body}`,
    ),
  },
  key: `page:${callId}:${key}`,
})

/** The end of a background call; delivered twice, it reaches the conversation once. */
export const backgroundOutcomeWake = (callId: string, output: Part[], isError: boolean): Wake => ({
  source: { kind: 'background', callId },
  input: { type: 'tool_outcome', callId, output, ...(isError ? { isError: true } : {}) },
  key: `background:${callId}`,
})

/** The harness input of a queued wake-up, at `at`; the key makes a retried delivery write once. */
export function inputOf(wake: QueuedWake, at: Date): Input {
  const key = wake.key ?? `wake:${wake.agentId}:${wake.seq}`
  const keyed =
    wake.input.type === 'message' ||
    wake.input.type === 'context' ||
    wake.input.type === 'agent_message'
  return { ...wake.input, at: at.toISOString(), ...(keyed ? { key } : {}) }
}

/** The kinds of item an input writes as its own, in the order the harness writes them. */
const written: Record<Input['type'], readonly Item['kind'][]> = {
  message: ['message'],
  context: ['context'],
  agent_message: ['agent_message'],
  tool_outcome: ['tool_result', 'tool_outcome'],
  permission: ['permission'],
  tool_answer: ['tool_answer'],
  interrupt: ['interrupted'],
  resume: ['resumed'],
  timeout: [],
}

/** The key under which the item of a wake-up keeps its source. */
export const WAKE_META = 'wake'

/**
 * The items of the first write of a call to `send`, with the wake-up's source on the item the
 * input wrote. When the input wrote nothing of its own, as a message already delivered, the items
 * are returned as they are.
 */
export function withWakeSource(items: readonly Item[], input: Input, wake: Wake): Item[] {
  const kinds = written[input.type]
  const index = items.findLastIndex((item) => kinds.includes(item.kind))
  if (index < 0) return [...items]
  return items.map((item, i) =>
    i === index
      ? ({ ...item, meta: { ...item.meta, [WAKE_META]: wake.source } as Meta } as Item)
      : item,
  )
}
