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
import { fileOfUri, isCall } from '@workers-intelligence-commons/wica-client/api'
import { quotedMessage } from '@workers-intelligence-commons/wica-client/passage'
import { count, dates } from '../language/format.ts'
import { say } from '../language/i18n.ts'

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>
type Usage = NonNullable<Of<'text'>['usage']>

/** What one item says: its heading, then its paragraphs. */
type Section = { readonly heading: string; readonly body: readonly string[] }

const timeWords = dates({
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const dayWords = dates({ dateStyle: 'full' })

/** A text kept as it is, in a fence longer than any run of backticks it holds. */
function fenced(text: string, language = ''): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${language}\n${text}\n${fence}`
}

const json = (value: unknown) => fenced(JSON.stringify(value, null, 2) ?? 'undefined', 'json')

const fileLine = (file: Extract<Part, { type: 'file' }>) => {
  const where = file.uri.startsWith('data:')
    ? say('rooms:fileInside', { characters: count(file.uri.length) })
    : fileOfUri(file.uri) !== null
      ? say('rooms:fileKept')
      : file.uri
  return say('rooms:file', { type: file.mediaType, where, sum: file.sha256 })
}

/** The parts of a message, whose texts are written by a person or a model and read as Markdown. */
const prose = (parts: readonly Part[]) =>
  parts.map((part) => (part.type === 'text' ? quotedMessage(part.text) : fileLine(part)))

/** The parts a tool gave back, whose texts are kept as they came. */
const output = (parts: readonly Part[]) =>
  parts.length === 0
    ? [say('rooms:gaveNothing')]
    : parts.map((part) => (part.type === 'text' ? fenced(part.text) : fileLine(part)))

/** What a response used, in the units the reply's details count in. */
const usageLine = (usage: Usage) =>
  say('rooms:used', {
    fresh: count(usage.input),
    reused: count(usage.cacheRead),
    stored: count(usage.cacheWrite),
    wrote: count(usage.output),
  })

const callLine = (call: ModelCallMeta) =>
  [
    call.model == null ? say('rooms:modelDefault') : say('rooms:modelNamed', { model: call.model }),
    ...(call.firstTextMs === undefined
      ? []
      : [say('rooms:firstWords', { ms: count(call.firstTextMs) })]),
    say('rooms:wholeReply', { ms: count(call.durationMs) }),
  ].join(', ')

/** What was measured and noted on an item, whatever its kind. */
function notes(item: Item): string[] {
  const { [MODEL_CALL_META]: call, ...others } = item.meta ?? {}
  const usage = 'usage' in item ? item.usage : undefined
  return [
    ...(call === undefined ? [] : [callLine(call as ModelCallMeta)]),
    ...(usage === undefined ? [] : [usageLine(usage)]),
    ...(Object.keys(others).length === 0
      ? []
      : [say('rooms:metaNotes', { notes: JSON.stringify(others) })]),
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
      say('rooms:runs', {
        modes: tool.modes.reduce<string>(
          (first, second) => (first === '' ? second : say('rooms:or', { first, second })),
          '',
        ),
      }),
      say('rooms:takes'),
      json(tool.inputSchema),
      ...(Object.values(declared).some((value) => value !== undefined)
        ? [say('rooms:declared'), json(declared)]
        : []),
    ]
  })
}

/** Who decided on a permission, as the person reads it. */
const decider = (by: string) => (by === 'person' ? say('rooms:deciderYou') : by)

function permissionOf(item: Of<'permission'>, tool: string): Section {
  switch (item.answer) {
    case 'allow':
      return {
        heading: say('rooms:wasAllowed', { tool }),
        body: [say('rooms:decidedBy', { who: decider(item.decidedBy) })],
      }
    case 'deny':
      return {
        heading: say('rooms:wasRefused', { tool }),
        body: [say('rooms:decidedBy', { who: decider(item.decidedBy) }), item.reason],
      }
    case 'pending':
      return {
        heading: say('rooms:waitsDecision', { tool }),
        body:
          item.decidedBy === undefined
            ? []
            : [say('rooms:decisionAskedBy', { who: decider(item.decidedBy) })],
      }
  }
}

/** What an item says. A new kind of item fails the type check here until it is written. */
function sectionOf(item: Item, replier: string, toolOf: (callId: string) => string): Section {
  switch (item.kind) {
    case 'opened':
      return {
        heading: say('rooms:instructions'),
        body: [
          item.instructions.trim() === '' ? say('rooms:none') : item.instructions,
          say('rooms:opened', {
            id: item.conversationId,
            freeText: item.freeText,
            tools: item.toolMode,
          }),
          ...(item.tools.length === 0
            ? []
            : [
                say('rooms:toolsListed', { tools: item.tools.map((tool) => tool.name).join(', ') }),
              ]),
        ],
      }
    case 'message':
      return {
        heading: say('rooms:you'),
        body: [
          ...prose(item.parts),
          ...(item.reasoning === undefined
            ? []
            : [say('rooms:reasoningAsked', { reasoning: item.reasoning })]),
        ],
      }
    case 'context':
      return {
        heading: say('rooms:addedByWica', { role: item.role }),
        body: [
          ...prose(item.parts),
          item.defer === true
            ? say('rooms:trustDeferred', { trust: item.trust })
            : say('rooms:trust', { trust: item.trust }),
        ],
      }
    case 'agent_message':
      return {
        heading: say('rooms:from', { name: item.agent }),
        body: [...prose(item.parts), say('rooms:trust', { trust: item.trust })],
      }
    case 'text':
      return {
        heading: item.stopped === true ? say('rooms:replyStopped', { name: replier }) : replier,
        body: [item.text],
      }
    case 'reasoning':
      return {
        heading:
          item.stopped === true
            ? say('rooms:reasoningStopped', { name: replier })
            : say('rooms:reasoning', { name: replier }),
        body: [
          ...(item.text === undefined ? [] : [item.text]),
          ...(item.opaque === undefined
            ? []
            : [say('rooms:opaqueReasoning', { provider: item.opaque.provider })]),
        ],
      }
    case 'tool_call':
      return {
        heading: say('rooms:usedTool', { name: replier, tool: item.tool }),
        body: [
          say('rooms:callMode', { id: item.callId, mode: item.mode }),
          say('rooms:input'),
          json(item.input),
        ],
      }
    case 'function_call':
      return {
        heading: say('rooms:usedTool', { name: replier, tool: item.tool }),
        body: [
          say('rooms:callOfScript', { id: item.callId, script: item.within }),
          say('rooms:input'),
          json(item.input),
        ],
      }
    case 'script_started':
      return {
        heading: say('rooms:scriptRuns'),
        body: [say('rooms:call', { id: item.callId })],
      }
    case 'script_paused':
      return {
        heading: say('rooms:scriptWaits'),
        body: [say('rooms:call', { id: item.callId })],
      }
    case 'permission':
      return permissionOf(item, toolOf(item.callId))
    case 'tool_running':
      return {
        heading: say('rooms:isRunning', { tool: toolOf(item.callId) }),
        body: [
          say('rooms:call', { id: item.callId }),
          ...(item.deadline === undefined ? [] : [say('rooms:until', { when: item.deadline })]),
        ],
      }
    case 'tool_question':
      return {
        heading: say('rooms:toolAsked', { tool: toolOf(item.callId) }),
        body: [
          say('rooms:call', { id: item.callId }),
          json(item.question),
          ...(item.state === undefined ? [] : [say('rooms:keptForTool'), json(item.state)]),
        ],
      }
    case 'tool_answer':
      return {
        heading: say('rooms:answerTo', { tool: toolOf(item.callId) }),
        body: [say('rooms:call', { id: item.callId }), json(item.answer)],
      }
    case 'tool_result':
    case 'tool_outcome': {
      const started = item.kind === 'tool_result' && item.receipt === true
      const tool = toolOf(item.callId)
      return {
        heading:
          item.isError === true
            ? say('rooms:failureOf', { tool })
            : started
              ? say('rooms:receiptOf', { tool })
              : say('rooms:resultOf', { tool }),
        body: [
          item.trust === undefined
            ? say('rooms:call', { id: item.callId })
            : say('rooms:callTrust', { id: item.callId, trust: item.trust }),
          ...output(item.output),
        ],
      }
    }
    case 'interrupted':
      return { heading: say('rooms:stopped'), body: [] }
    case 'resumed':
      return { heading: say('rooms:startedAgain'), body: [] }
    case 'model_failed':
      return {
        heading: say('rooms:modelFailed'),
        body: [fenced(item.error), ...(item.failure === undefined ? [] : [json(item.failure)])],
      }
    case 'compacted':
      return {
        heading: say('rooms:summedUp'),
        body: [say('rooms:nowReads', { from: item.from, to: item.to }), item.summary],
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
  return say('rooms:usedInAll', {
    all: count(read + wrote),
    read: count(read),
    wrote: count(wrote),
  })
}

/** The whole conversation, from everything its journal holds. */
export function wholeConversation(conversation: {
  readonly title: string
  /** Who the replies are from. */
  readonly replier: string
  readonly items: readonly Item[]
}): string {
  const tools = new Map(
    conversation.items.flatMap((item) => (isCall(item) ? [[item.callId, item.tool] as const] : [])),
  )
  const toolOf = (callId: string) => tools.get(callId) ?? callId
  const parts = [`# ${conversation.title}`]
  let day = ''
  for (const item of conversation.items) {
    const at = new Date(item.at)
    const itsDay = dayWords(at)
    if (itsDay !== day) parts.push(`**${itsDay}**`)
    day = itsDay
    const { heading, body } = sectionOf(item, conversation.replier, toolOf)
    parts.push(`## ${heading} · ${timeWords(at)}`, ...body, ...notes(item))
  }
  for (const item of conversation.items)
    if (item.kind === 'opened' && item.tools.length > 0)
      parts.push(`## ${say('rooms:toolsGiven', { number: item.tools.length })}`, ...toolsOf(item))
  return `${parts.join('\n\n')}\n`
}
