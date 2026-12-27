// The few words every service describes its input with, as JSON schema.

import { Refusal } from '../refusal.ts'

export const text = (description: string) => ({ type: 'string', description }) as const

export const flag = (description: string) => ({ type: 'boolean', description }) as const

export const number = (description: string) => ({ type: 'number', description }) as const

export const list = (items: unknown, description: string) =>
  ({ type: 'array', items, description }) as const

export const oneOf = (values: readonly string[], description: string) =>
  ({ type: 'string', enum: values, description }) as const

export const object = (
  properties: Readonly<Record<string, unknown>>,
  required: readonly string[] = [],
) => ({ type: 'object', properties, required, additionalProperties: false }) as const

/** A service that takes nothing. */
export const NOTHING = object({})

/** What a service was sent, which it reads itself. */
export type Input = Readonly<Record<string, unknown>>

/** The id a field names; what is not a text is the id of nothing. */
export const idOf = (value: unknown): string => (typeof value === 'string' ? value : '')

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The value as JSON text with its keys in order, so equal inputs read the same. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isRecord(value))
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

/** The schema of one rule on tool calls. */
export const RULE_INPUT = {
  type: 'object',
  description: 'A rule on tool calls.',
  properties: {
    name: text('A short name.'),
    tool: text('The tool it is about; `*` stands for any text. Every tool when left out.'),
    answer: oneOf(
      ['allow', 'pending', 'deny'],
      'What happens to a call that matches: it goes ahead, the person is asked, or it is refused.',
    ),
    reason: text('Why, which the agent reads; needed to refuse a call.'),
    program: text('The one program of the person whose calls it answers; everyone when left out.'),
  },
  required: ['answer'],
} as const

/** The schema of a list of rules, the first that matches a call answering it. */
export const RULES_INPUT = list(RULE_INPUT, 'The whole list of rules, in order.')

/** The moment a change of permission ends by itself. */
export const UNTIL_INPUT = text(
  'When the change ends by itself and what it replaced applies again, as an ISO 8601 date with its time zone. Left out, it lasts until the person changes it.',
)

/** The end the input gives a change; `null` when it gives none. */
export function untilOf(input: Input, now: Date): Date | null | Refusal {
  if (input.until === undefined || input.until === null) return null
  const until = typeof input.until === 'string' ? new Date(input.until) : null
  if (until === null || Number.isNaN(until.getTime()))
    return new Refusal('InvalidRequest', '`until` must be an ISO 8601 date.')
  return until > now ? until : new Refusal('InvalidRequest', '`until` is already past.')
}
