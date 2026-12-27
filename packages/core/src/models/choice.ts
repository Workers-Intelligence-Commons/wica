// The model a conversation uses when the person named none for its message (ADR 0065): the nearest
// level that set one wins, then a model the payer's access reaches, and the Test provider last.
// This file only decides; the models module reads the levels and the models reached.

import { REASONING_LEVELS, type ReasoningLevel } from '@workers-intelligence-commons/harness'
import type { ModelView } from '@workers-intelligence-commons/wica-client/api'
import { type ChosenModel, type ModelChoice, TEST_PROVIDER } from './port.ts'

/** The model the Test provider answers with when nothing else is chosen. */
export const TEST_DEFAULT = `${TEST_PROVIDER}/replies`

/** A stored or sent level, or `null` for none or for a word that names no level. */
export const reasoningOf = (value: unknown): ReasoningLevel | null =>
  (REASONING_LEVELS as readonly unknown[]).includes(value) ? (value as ReasoningLevel) : null

/** What each level set, the payer's being `null` for a guest, who has no level of its own. */
export type ModelLevels = {
  readonly wicamarade: ModelChoice | null
  readonly payer: {
    readonly kind: 'person' | 'organization'
    readonly choice: ModelChoice | null
  } | null
  readonly instance: ModelChoice | null
}

/** The nearest level that set a model, or `null` when none did. */
export function nearestLevel(levels: ModelLevels): ChosenModel | null {
  if (levels.wicamarade) return { ...levels.wicamarade, level: 'wicamarade' }
  if (levels.payer?.choice) return { ...levels.payer.choice, level: levels.payer.kind }
  if (levels.instance) return { ...levels.instance, level: 'instance' }
  return null
}

/**
 * When no level set a model: the first model of the payer's own access, then the first the
 * instance offers, its own model or its access, which serves everyone after their own (ADR 0022),
 * and the Test provider only when none is reached. `models` lists them in the order the providers
 * are preferred.
 */
export function reachableModel(
  models: readonly ModelView[],
  payer: 'person' | 'organization' | null,
): ChosenModel {
  const own = payer === null ? undefined : models.find((m) => m.access === payer)
  const found = own ?? models.find((m) => m.provider.id !== TEST_PROVIDER)
  return found
    ? { model: found.id, reasoning: null, level: 'reachable' }
    : { model: TEST_DEFAULT, reasoning: null, level: 'test' }
}
