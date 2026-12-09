// The line under a reply: its model, its reasoning level, its speed and its tokens, from what Wica
// measured of the model call and the usage the provider reported. Nothing is estimated: a part
// that was not measured is left out.

import {
  type Item,
  MODEL_CALL_META,
  type ModelCallMeta,
  type ModelsView,
  type ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import { modelName } from '../composer/choice.ts'

/** The tokens of one model response, as the provider counts them. */
type Usage = NonNullable<Extract<Item, { kind: 'text' }>['usage']>

const count = new Intl.NumberFormat('en')

/** Under a second in milliseconds, so that a fast first text does not read as zero. */
const seconds = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`

/** What one model call wrote, measured and reported. */
export type Call = {
  readonly meta: ModelCallMeta
  readonly usage: Usage | undefined
  readonly reasoning: ReasoningLevel | undefined
}

/**
 * Output tokens per second of writing: from the first text to the end, or over the whole call when
 * no text came before the end.
 */
export function tokensPerSecond(call: Call): number | null {
  // A provider that counted no output, as the Test provider, gives no speed.
  if (call.usage === undefined || call.usage.output === 0) return null
  const writing = call.meta.durationMs - (call.meta.firstTextMs ?? 0)
  return writing > 0 ? (call.usage.output * 1000) / writing : null
}

/** The parts of the line, in reading order. */
export function callDetails(call: Call, models: ModelsView | null): string[] {
  const { meta, usage } = call
  const parts = [modelName(models, meta.model)]
  if (call.reasoning !== undefined) parts.push(`${call.reasoning} reasoning`)
  if (meta.firstTextMs !== undefined) parts.push(`${seconds(meta.firstTextMs)} to first words`)
  const speed = tokensPerSecond(call)
  if (speed !== null) parts.push(`${count.format(Math.round(speed))} out a second`)
  parts.push(`${seconds(meta.durationMs)} in all`)
  if (usage !== undefined) {
    const input = usage.input + usage.cacheRead + usage.cacheWrite
    parts.push(
      usage.cacheRead > 0
        ? `${count.format(input)} in, ${count.format(usage.cacheRead)} cached`
        : `${count.format(input)} in`,
      `${count.format(usage.output)} out`,
    )
  }
  return parts
}

/** The kinds of item a model response is made of. */
const RESPONSE = new Set<Item['kind']>(['text', 'reasoning', 'tool_call'])

const callMeta = (item: Item): ModelCallMeta | undefined =>
  (item.meta as Record<string, unknown> | undefined)?.[MODEL_CALL_META] as ModelCallMeta | undefined

/**
 * The model call of each reply, by the identifier of the reply's last text: the response's items
 * come together, and the last of them carries what was measured of the call. A response with no
 * text, only calls of tools, shows no line.
 */
export function replyCalls(items: readonly Item[]): ReadonlyMap<string, Call> {
  const calls = new Map<string, Call>()
  let reasoning: ReasoningLevel | undefined
  let lastText: string | undefined
  for (const item of items) {
    if (item.kind === 'message') reasoning = item.reasoning
    if (!RESPONSE.has(item.kind)) {
      lastText = undefined
      continue
    }
    if (item.kind === 'text' && item.text.trim() !== '') lastText = item.id
    const meta = callMeta(item)
    if (meta === undefined) continue
    if (lastText !== undefined)
      calls.set(lastText, {
        meta,
        usage: 'usage' in item ? item.usage : undefined,
        reasoning,
      })
    lastText = undefined
  }
  return calls
}
