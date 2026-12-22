// Compaction as Wica shapes it (ADR 0014). The harness compacts by itself when the context
// fills; an agent also compacts on request, keeping what it names. Its general note (ADR 0058)
// enters the context again only through the summary a compaction writes, so the prompt cache holds
// between two compactions.

import type {
  Item,
  ItemOf,
  ModelEvent,
  ModelItem,
  ModelPort,
  ModelRequest,
  ViewEntry,
} from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'

/**
 * The start of the prompt with which the harness asks for a summary. The harness does not export
 * it, so a test checks it against the SDK's own prompt.
 */
export const SUMMARY_PROMPT_START = 'Summarize the conversation so far for your own later use'

const lastEntryText = (request: ModelRequest): string | undefined => {
  const last = request.view.at(-1)
  if (last?.kind !== 'context') return undefined
  return last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

/** Whether the request asks the model for the summary of a compaction. */
export const isSummaryRequest = (request: ModelRequest): boolean =>
  lastEntryText(request)?.startsWith(SUMMARY_PROMPT_START) === true

export const memoryBlock = (memory: string): string =>
  `\n\nYour general note, which you keep at own/general.md:\n${memory}`

/**
 * The model, with the agent's general note (ADR 0058) added at the end of every summary it writes.
 * The note is read when the summary is asked for, so the summary carries its latest version.
 */
export function withPinnedMemory(model: ModelPort, memoryOf: () => Promise<string>): ModelPort {
  return {
    contextSize: model.contextSize,
    reasoningLevels: model.reasoningLevels,
    stream: (request) => {
      if (!isSummaryRequest(request)) return model.stream(request)
      // A memory that cannot be read leaves the summary without it, rather than failing it.
      const tail: Stream.Stream<ModelEvent> = Stream.unwrap(
        Effect.promise(() => memoryOf().catch(() => '')).pipe(
          Effect.map((memory) =>
            memory.trim() === ''
              ? Stream.empty
              : Stream.succeed<ModelEvent>({
                  type: 'part',
                  part: { type: 'text', text: memoryBlock(memory) },
                }),
          ),
        ),
      )
      return Stream.concat(model.stream(request), tail)
    },
  }
}

const isModelItem = (item: Item): item is ModelItem =>
  item.kind === 'message' ||
  item.kind === 'context' ||
  item.kind === 'agent_message' ||
  item.kind === 'text' ||
  item.kind === 'reasoning' ||
  item.kind === 'tool_call' ||
  item.kind === 'tool_result' ||
  item.kind === 'tool_outcome'

const isOutput = (item: Item | undefined) =>
  item?.kind === 'text' || item?.kind === 'reasoning' || item?.kind === 'tool_call'

/** The item as the model reads it: without the application's metadata or the usage. */
function seen(item: ModelItem): ModelItem {
  const { meta: _meta, ...rest } = item as ModelItem & { usage?: unknown }
  const { usage: _usage, ...bare } = rest as typeof rest & { usage?: unknown }
  return bare as ModelItem
}

export type Range = { readonly from: string; readonly to: string }

/**
 * What a compaction asked by the call `callId` replaces: everything the model sees after the last
 * summary and before the response that made the call, which stays whole with its result. Undefined
 * when nothing lies there.
 */
export function requestedRange(items: readonly Item[], callId: string): Range | undefined {
  const call = items.findIndex((i) => i.kind === 'tool_call' && i.callId === callId)
  if (call < 0) return undefined
  let start = call
  while (start > 0 && isOutput(items[start - 1])) start--
  const last = items.findLast((i): i is ItemOf<'compacted'> => i.kind === 'compacted')
  const after = last === undefined ? 0 : items.findIndex((i) => i.id === last.to) + 1
  const range = items.slice(after, start).filter(isModelItem)
  const from = range[0]
  const to = range.at(-1)
  return from && to ? { from: from.id, to: to.id } : undefined
}

/**
 * The request for the summary of `range`: the last summary, the items of the range, then the
 * harness's own prompt with what the agent asked to keep.
 */
export function summaryRequest(options: {
  readonly items: readonly Item[]
  readonly range: Range
  readonly keep: string
  readonly prompt: string
  readonly conversationId: string
  readonly at: string
}): ModelRequest {
  const { items, range } = options
  const opened = items.find((i): i is ItemOf<'opened'> => i.kind === 'opened')
  const last = items.findLast((i): i is ItemOf<'compacted'> => i.kind === 'compacted')
  const from = items.findIndex((i) => i.id === range.from)
  const to = items.findIndex((i) => i.id === range.to)
  const view: ViewEntry[] = [
    ...(last ? [{ kind: 'summary', text: last.summary } as const] : []),
    ...items
      .slice(from, to + 1)
      .filter(isModelItem)
      .map(seen),
    {
      kind: 'context',
      id: `${range.to}:summary-request`,
      at: options.at,
      role: 'user',
      trust: 'owner',
      parts: [
        {
          type: 'text',
          text:
            options.keep.trim() === ''
              ? options.prompt
              : `${options.prompt}\nKeep in full, word for word where it matters: ${options.keep}`,
        },
      ],
    },
  ]
  return {
    conversationId: options.conversationId,
    instructions: opened?.instructions ?? '',
    tools: opened?.tools ?? [],
    toolSearch: opened?.toolMode === 'open',
    view,
  }
}

/** The prompt Wica asks with: it starts as the harness's own, so the memory joins it too. */
export const REQUESTED_SUMMARY_PROMPT = `${SUMMARY_PROMPT_START}: what was asked, what was done, what was found, and what is still open. Keep names, numbers and decisions exactly. Answer with the summary as text only, and call no tool.`
