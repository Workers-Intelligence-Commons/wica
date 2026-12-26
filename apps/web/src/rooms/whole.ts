// The whole conversation as a Markdown document: everything its journal holds, in the order it
// happened, laid out to be read rather than as JSON. Pure. What the screen folds or leaves out is
// written here in full: the instructions, the tools, the reasoning, what each tool was given and
// gave back, the permissions, the summaries, and what each reply used.
//
// The tools are named with the instructions and written in full at the end, because their
// descriptions are longer than most conversations and would stand before the first message.
//
// Two things are named rather than written, because nobody can read them: the reasoning a provider
// sends encrypted, and the bytes of a file kept inside the conversation.

import {
  type Item,
  MODEL_CALL_META,
  type ModelCallMeta,
  type Part,
} from '@workers-intelligence-commons/wica-client'
import { fileOfUri } from '@workers-intelligence-commons/wica-client/api'
import { quotedMessage } from '@workers-intelligence-commons/wica-client/passage'

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>
type Usage = NonNullable<Of<'text'>['usage']>

/** What one item says: its heading, then its paragraphs. */
type Section = { readonly heading: string; readonly body: readonly string[] }

const count = new Intl.NumberFormat('en')

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const dayFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full' })

/** A text kept as it is, in a fence longer than any run of backticks it holds. */
function fenced(text: string, language = ''): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${language}\n${text}\n${fence}`
}

const json = (value: unknown) => fenced(JSON.stringify(value, null, 2) ?? 'undefined', 'json')

const fileLine = (file: Extract<Part, { type: 'file' }>) => {
  const where = file.uri.startsWith('data:')
    ? `kept in the conversation, ${count.format(file.uri.length)} characters not written here`
    : fileOfUri(file.uri) !== null
      ? "kept with the conversation's files"
      : file.uri
  return `File: ${file.mediaType}, ${where} (SHA-256 ${file.sha256})`
}

/** The parts of a message, whose texts are written by a person or a model and read as Markdown. */
const prose = (parts: readonly Part[]) =>
  parts.map((part) => (part.type === 'text' ? quotedMessage(part.text) : fileLine(part)))

/** The parts a tool gave back, whose texts are kept as they came. */
const output = (parts: readonly Part[]) =>
  parts.length === 0
    ? ['It gave nothing back.']
    : parts.map((part) => (part.type === 'text' ? fenced(part.text) : fileLine(part)))

/** What a response used, in the units the reply's details count in. */
const usageLine = (usage: Usage) =>
  `Read ${count.format(usage.input)} new units, ${count.format(usage.cacheRead)} reused and ${count.format(usage.cacheWrite)} stored for reuse. Wrote ${count.format(usage.output)} units.`

const callLine = (call: ModelCallMeta) =>
  [
    `Model: ${call.model ?? 'the default one'}`,
    ...(call.firstTextMs === undefined
      ? []
      : [`first words after ${count.format(call.firstTextMs)} ms`]),
    `whole reply in ${count.format(call.durationMs)} ms`,
  ].join(', ')

/** What was measured and noted on an item, whatever its kind. */
function notes(item: Item): string[] {
  const { [MODEL_CALL_META]: call, ...others } = item.meta ?? {}
  const usage = 'usage' in item ? item.usage : undefined
  return [
    ...(call === undefined ? [] : [callLine(call as ModelCallMeta)]),
    ...(usage === undefined ? [] : [usageLine(usage)]),
    ...(Object.keys(others).length === 0 ? [] : [`Notes: ${JSON.stringify(others)}`]),
  ]
}

/** The tools the conversation opened with, each with what it takes and how it was declared. */
function toolsOf(opened: Of<'opened'>): string[] {
  const specs = new Map(opened.specs.map((spec) => [spec.name, spec]))
  return opened.tools.flatMap((tool) => {
    const { annotations, meta, backgroundLimitMs } = specs.get(tool.name) ?? {}
    const declared = { annotations, meta, backgroundLimitMs }
    return [
      `### ${tool.name}`,
      tool.description,
      `Runs: ${tool.modes.join(' or ')}`,
      'What it takes:',
      json(tool.inputSchema),
      ...(Object.values(declared).some((value) => value !== undefined)
        ? ['How it was declared:', json(declared)]
        : []),
    ]
  })
}

/** Who decided on a permission, as the person reads it. */
const decider = (by: string) => (by === 'person' ? 'you' : by)

function permissionOf(item: Of<'permission'>, tool: string): Section {
  switch (item.answer) {
    case 'allow':
      return { heading: `${tool} was allowed`, body: [`Decided by: ${decider(item.decidedBy)}`] }
    case 'deny':
      return {
        heading: `${tool} was refused`,
        body: [`Decided by: ${decider(item.decidedBy)}`, item.reason],
      }
    case 'pending':
      return {
        heading: `${tool} waits for a decision`,
        body: item.decidedBy === undefined ? [] : [`Asked by: ${decider(item.decidedBy)}`],
      }
  }
}

/** What an item says. A new kind of item fails the type check here until it is written. */
function sectionOf(item: Item, replier: string, toolOf: (callId: string) => string): Section {
  switch (item.kind) {
    case 'opened':
      return {
        heading: 'Instructions',
        body: [
          item.instructions.trim() === '' ? 'None.' : item.instructions,
          `Conversation: ${item.conversationId}. Free text: ${item.freeText}. Tools: ${item.toolMode}.`,
          ...(item.tools.length === 0
            ? []
            : [
                `Tools it was given, written in full at the end: ${item.tools.map((tool) => tool.name).join(', ')}.`,
              ]),
        ],
      }
    case 'message':
      return {
        heading: 'You',
        body: [
          ...prose(item.parts),
          ...(item.reasoning === undefined ? [] : [`Reasoning asked for: ${item.reasoning}`]),
        ],
      }
    case 'context':
      return {
        heading: `Added by Wica, as ${item.role}`,
        body: [
          ...prose(item.parts),
          `Trust: ${item.trust}${item.defer === true ? '. Waits for the next message.' : ''}`,
        ],
      }
    case 'agent_message':
      return {
        heading: `From ${item.agent}`,
        body: [...prose(item.parts), `Trust: ${item.trust}`],
      }
    case 'text':
      return { heading: item.stopped === true ? `${replier}, stopped` : replier, body: [item.text] }
    case 'reasoning':
      return {
        heading: `${replier}, reasoning${item.stopped === true ? ', stopped' : ''}`,
        body: [
          ...(item.text === undefined ? [] : [item.text]),
          ...(item.opaque === undefined
            ? []
            : [`${item.opaque.provider} also sent reasoning that only it can read.`]),
        ],
      }
    case 'tool_call':
      return {
        heading: `${replier} used ${item.tool}`,
        body: [`Call: ${item.callId}, ${item.mode}`, 'Input:', json(item.input)],
      }
    case 'permission':
      return permissionOf(item, toolOf(item.callId))
    case 'tool_running':
      return {
        heading: `${toolOf(item.callId)} is running`,
        body: [
          `Call: ${item.callId}`,
          ...(item.deadline === undefined ? [] : [`Until: ${item.deadline}`]),
        ],
      }
    case 'tool_question':
      return {
        heading: `${toolOf(item.callId)} asked`,
        body: [
          `Call: ${item.callId}`,
          json(item.question),
          ...(item.state === undefined ? [] : ['Kept for the tool:', json(item.state)]),
        ],
      }
    case 'tool_answer':
      return {
        heading: `Answer to ${toolOf(item.callId)}`,
        body: [`Call: ${item.callId}`, json(item.answer)],
      }
    case 'tool_result':
    case 'tool_outcome': {
      const started = item.kind === 'tool_result' && item.receipt === true
      const word = item.isError === true ? 'Failure' : started ? 'Receipt' : 'Result'
      return {
        heading: `${word} of ${toolOf(item.callId)}`,
        body: [
          `Call: ${item.callId}${item.trust === undefined ? '' : `. Trust: ${item.trust}`}`,
          ...output(item.output),
        ],
      }
    }
    case 'interrupted':
      return { heading: 'Stopped', body: [] }
    case 'resumed':
      return { heading: 'Started again', body: [] }
    case 'model_failed':
      return {
        heading: 'The model failed',
        body: [fenced(item.error), ...(item.failure === undefined ? [] : [json(item.failure)])],
      }
    case 'compacted':
      return {
        heading: 'Earlier messages summed up',
        body: [`From ${item.from} to ${item.to}, the model now reads this:`, item.summary],
      }
  }
}

/**
 * What the whole conversation used, in a sentence, or `null` when its provider counted nothing,
 * as the Test provider. Every response counts, a failed one and a summary too: each cost what it
 * used. The provider counts text in units of a few letters, which the screen calls units.
 */
export function usedInAll(items: readonly Item[]): string | null {
  let read = 0
  let wrote = 0
  for (const item of items) {
    const usage = 'usage' in item ? item.usage : undefined
    if (usage === undefined) continue
    read += usage.input + usage.cacheRead + usage.cacheWrite
    wrote += usage.output
  }
  if (read + wrote === 0) return null
  return `${count.format(read + wrote)} units used in all: ${count.format(read)} read and ${count.format(wrote)} written.`
}

/** The whole conversation, from everything its journal holds. */
export function wholeConversation(conversation: {
  readonly title: string
  /** Who the replies are from. */
  readonly replier: string
  readonly items: readonly Item[]
}): string {
  const tools = new Map(
    conversation.items.flatMap((item) =>
      item.kind === 'tool_call' ? [[item.callId, item.tool] as const] : [],
    ),
  )
  const toolOf = (callId: string) => tools.get(callId) ?? callId
  const parts = [`# ${conversation.title}`]
  let day = ''
  for (const item of conversation.items) {
    const at = new Date(item.at)
    const itsDay = dayFormat.format(at)
    if (itsDay !== day) parts.push(`**${itsDay}**`)
    day = itsDay
    const { heading, body } = sectionOf(item, conversation.replier, toolOf)
    parts.push(`## ${heading} · ${timeFormat.format(at)}`, ...body, ...notes(item))
  }
  for (const item of conversation.items)
    if (item.kind === 'opened' && item.tools.length > 0)
      parts.push(`## Tools it was given (${item.tools.length})`, ...toolsOf(item))
  return `${parts.join('\n\n')}\n`
}
