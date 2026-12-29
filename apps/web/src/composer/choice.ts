// The model and reasoning level of the next message, as the composer offers them (ADR 0022): the
// models the person's access reaches, grouped by provider, and the levels the chosen model takes.

import { groupOptions } from '@workers-intelligence-commons/components'
import type {
  AnsweringModelView,
  ModelProviderView,
  ModelsView,
  ModelView,
  ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import { say } from '../language/i18n.ts'

/** A model as the Picker lists it: `group` is its provider's name. */
export type ModelOption = {
  readonly value: string
  readonly label: string
  readonly group: string
  readonly slug: string
}

/** The group of a model the person's access no longer reaches. */
// no translation: it names the group, which the menu shows no heading for.
export const UNAVAILABLE = 'Unavailable'

/** The models of one provider, as the menu lists them under its name. */
export type ModelGroup = {
  readonly name: string
  readonly models: readonly ModelOption[]
}

/**
 * The models to choose from, each under its provider. A `chosen` model that the list no longer
 * holds comes first, under its identifier, so the composer still says what the conversation used.
 */
export function modelOptions(models: ModelsView, chosen: string | null): ModelOption[] {
  const options = models.models.map((m) => ({
    value: m.id,
    label: m.name,
    group: m.provider.name,
    slug: m.id,
  }))
  if (chosen !== null && !models.models.some((m) => m.id === chosen))
    options.unshift({ value: chosen, label: chosen, group: UNAVAILABLE, slug: chosen })
  return options
}

/**
 * The models a filter keeps, by provider: every word typed must appear in the model's name, in its
 * provider or in its identifier, and what stands before a slash must start the provider's name, so
 * that `/` picks a provider and the words after it pick among its models. The rule is the design
 * system's, the one its own Picker follows (`groupOptions`).
 */
export function groupModels(
  options: readonly ModelOption[],
  filter: string,
): readonly ModelGroup[] {
  const byValue = new Map(options.map((option) => [option.value, option]))
  return groupOptions([...options], filter).map((group) => ({
    name: group.name ?? '',
    models: group.options.flatMap((option) => {
      const model = byValue.get(option.value)
      return model === undefined ? [] : [model]
    }),
  }))
}

/** The model a conversation answers with: the one it names, otherwise the default. */
export const modelOf = (models: ModelsView, model: string | null): ModelView | undefined =>
  models.models.find((m) => m.id === (model ?? models.default))

/** The name the person reads for a model, its identifier when the list does not hold it. */
export const modelName = (models: ModelsView | null, model: string | null): string => {
  const found = models ? modelOf(models, model) : undefined
  return found?.name ?? model ?? say('composer:theDefaultModel')
}

export const LEVEL_NAMES: Record<ReasoningLevel, string> = {
  get off() {
    return say('composer:levelOff')
  },
  get minimal() {
    return say('composer:levelMinimal')
  },
  get low() {
    return say('composer:levelLow')
  },
  get medium() {
    return say('composer:levelMedium')
  },
  get high() {
    return say('composer:levelHigh')
  },
  get xhigh() {
    return say('composer:levelXhigh')
  },
  get max() {
    return say('composer:levelMax')
  },
}

/** A level as a chip under the heading "Reasoning" names it, without repeating the heading. */
export const LEVEL_CHIPS: Record<ReasoningLevel, string> = {
  get off() {
    return say('composer:chipOff')
  },
  get minimal() {
    return say('composer:chipMinimal')
  },
  get low() {
    return say('composer:chipLow')
  },
  get medium() {
    return say('composer:chipMedium')
  },
  get high() {
    return say('composer:chipHigh')
  },
  get xhigh() {
    return say('composer:chipXhigh')
  },
  get max() {
    return say('composer:chipMax')
  },
}

/**
 * A model's name under its provider's heading, without the provider's name when the model's
 * name starts with it, as in "Test: replies" under "Test".
 */
export const nameUnder = (provider: string, name: string): string =>
  name.startsWith(`${provider}: `) ? name.slice(provider.length + 2) : name

/** The levels the model takes, weakest first; none for a model that does not reason. */
export const levelsOf = (
  models: ModelsView | null,
  model: string | null,
): readonly ReasoningLevel[] => (models ? (modelOf(models, model)?.reasoningLevels ?? []) : [])

/**
 * The level kept for the next message once the model changes: the chosen one if the model takes
 * it, otherwise the provider's own choice.
 */
export const keptLevel = (
  level: ReasoningLevel | null,
  levels: readonly ReasoningLevel[],
): ReasoningLevel | null => (level !== null && levels.includes(level) ? level : null)

/**
 * A model's short name, without the maker its provider puts before a colon, as OpenRouter names
 * "Qwen: Qwen4 35B", and starting with a capital.
 */
export const shortName = (name: string): string => {
  const short = name.includes(': ') ? name.slice(name.lastIndexOf(': ') + 2) : name
  return short.charAt(0).toLocaleUpperCase() + short.slice(1)
}

/** What the composer's model button shows, and its name for a screen reader. */
export type ButtonWords = {
  /** The provider whose credit the call uses; `null` while the models load. */
  readonly provider: ModelProviderView | null
  /** The model's short name, then the thinking level in words when the model reasons. */
  readonly text: string
  readonly label: string
}

/**
 * The model the next message goes with, and its thinking level (the wica-interface skill, "Shown
 * or hidden"). A choice that names no model is the one the levels above choose (ADR 0065), at
 * their level.
 */
export function buttonWords(models: ModelsView | null, choice: Choice): ButtonWords {
  if (models === null)
    return {
      provider: null,
      text: say('composer:loadingModels'),
      label: say('composer:loadingModels'),
    }
  const id = choice.model ?? models.default
  const found = modelOf(models, id)
  const providerId = id.split('/')[0] ?? id
  const provider = found?.provider ?? { id: providerId, name: providerId, logo: null }
  const name = shortName(found?.name ?? id)
  const levels = found?.reasoningLevels ?? []
  const level = choice.reasoning ?? (choice.model === null ? models.defaultReasoning : null)
  const text =
    levels.length === 0
      ? name
      : `${name} · ${level === null ? say('composer:default') : LEVEL_CHIPS[level]}`
  return { provider, text, label: say('composer:changeModel', { text, provider: provider.name }) }
}

/** The same words for a model the person does not choose, and who does. */
export function saidWords(model: AnsweringModelView): {
  readonly text: string
  readonly label: string
} {
  const models: ModelsView = {
    default: model.id,
    defaultReasoning: model.reasoning,
    defaultLevel: 'reachable',
    models: [{ ...model, contextSize: 0, access: null }],
  }
  const { text } = buttonWords(models, { model: null, reasoning: null })
  return {
    text,
    label: say('composer:modelNotYours', { text, provider: model.provider.name }),
  }
}

/** What the person chose for the next message: `null` leaves it to the conversation. */
export type Choice = {
  readonly model: string | null
  readonly reasoning: ReasoningLevel | null
}
