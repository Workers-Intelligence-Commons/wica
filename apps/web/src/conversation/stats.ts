// The details under a reply: its model, its reasoning level, its speed and its tokens, from what Wica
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
import { count, numbers } from '../language/format.ts'
import { say } from '../language/i18n.ts'

/** The tokens of one model response, as the provider counts them. */
type Usage = NonNullable<Extract<Item, { kind: 'text' }>['usage']>

const tenths = numbers({ minimumFractionDigits: 1, maximumFractionDigits: 1 })
const wholes = numbers({ maximumFractionDigits: 0 })

/** Under a second in milliseconds, so that a fast first text does not read as zero. */
const seconds = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms < 10_000 ? tenths : wholes)(ms / 1000)} s`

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

/** One detail of a reply: what it is, and its value. */
export type Detail = { readonly label: string; readonly value: string }

/**
 * The details of a reply, in reading order. The provider counts text in units of a few letters,
 * which the details call units, read and written.
 */
export function callDetails(call: Call, models: ModelsView | null): Detail[] {
  const { meta, usage } = call
  // The default model may have changed since, so a reply that did not note its model names none.
  const model =
    meta.model === null ? say('conversation:defaultModelThen') : modelName(models, meta.model)
  const parts: Detail[] = [{ label: say('conversation:model'), value: model }]
  if (call.reasoning !== undefined)
    parts.push({ label: say('conversation:reasoning'), value: call.reasoning })
  if (meta.firstTextMs !== undefined)
    parts.push({ label: say('conversation:firstWordsAfter'), value: seconds(meta.firstTextMs) })
  parts.push({ label: say('conversation:wholeReplyIn'), value: seconds(meta.durationMs) })
  const speed = tokensPerSecond(call)
  if (speed !== null)
    parts.push({
      label: say('conversation:speed'),
      value: say('conversation:unitsASecond', { units: count(Math.round(speed)) }),
    })
  // A provider that counted nothing, as the Test provider, gives no amounts to show.
  const counted =
    usage !== undefined && usage.input + usage.cacheRead + usage.cacheWrite + usage.output > 0
  if (usage !== undefined && counted) {
    const input = usage.input + usage.cacheRead + usage.cacheWrite
    parts.push(
      {
        label: say('conversation:read'),
        value:
          usage.cacheRead > 0
            ? say('conversation:unitsReused', {
                units: count(input),
                reused: count(usage.cacheRead),
              })
            : say('conversation:units', { units: count(input) }),
      },
      {
        label: say('conversation:wrote'),
        value: say('conversation:units', { units: count(usage.output) }),
      },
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
    // A program's message keeps the level it asked for beside who sent it.
    if (item.kind === 'agent_message')
      reasoning = (item.meta?.['wake'] as { reasoning?: ReasoningLevel } | undefined)?.reasoning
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
