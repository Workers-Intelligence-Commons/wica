// When setup shows, and where a person is in it (the wica-interface skill, "The house crab"). Setup
// shows to a person who reaches no model of their own and has no Wicamarade yet, until they finish
// or skip it, which Wica keeps on the server for every device. Between two visits of the same
// browser, the step reached is kept here, so a sign-in to a service that leaves the page and comes
// back lands on the same step.

import type { ModelsView } from '@workers-intelligence-commons/wica-client'

export const STEPS = ['welcome', 'model', 'tools', 'wicamarade'] as const
export type SetupStep = (typeof STEPS)[number]

/** The words of each stone of the progress. */
export const STEP_WORDS: Readonly<Record<SetupStep, string>> = {
  welcome: 'What it is',
  model: 'Model',
  tools: 'Tools',
  wicamarade: 'First Wicamarade',
}

/** Where the person is in setup: the step, and the Wicamarade born at the last step, if any. */
export type SetupPlace = { readonly step: SetupStep; readonly born: string | null }

export const FIRST_PLACE: SetupPlace = { step: 'welcome', born: null }

/**
 * Whether any model reaches the person through access someone pays for: their own, an
 * organization's or this Wica's. The Test provider, always there, does not count.
 */
export const reachesModels = (models: ModelsView): boolean =>
  models.models.some((model) => model.access !== null)

/**
 * Whether setup shows: never once it ended; always while a step of it is kept, so that it goes on
 * where it was; otherwise only to a person with no model access and no Wicamarade.
 */
export function setupDue(given: {
  readonly setupEndedAt: string | null
  readonly kept: SetupPlace | null
  readonly wicamarades: number
  readonly models: ModelsView
}): boolean {
  if (given.setupEndedAt !== null) return false
  if (given.kept !== null) return true
  return given.wicamarades === 0 && !reachesModels(given.models)
}

/** The step after `step`, `null` after the last one. */
export const stepAfter = (step: SetupStep): SetupStep | null =>
  STEPS[STEPS.indexOf(step) + 1] ?? null

/** The step before `step`, `null` before the first one. */
export const stepBefore = (step: SetupStep): SetupStep | null =>
  STEPS[STEPS.indexOf(step) - 1] ?? null

const keyOf = (personId: string) => `wica:setup:${personId}`

const isStep = (value: unknown): value is SetupStep =>
  typeof value === 'string' && (STEPS as readonly string[]).includes(value)

/** The place this browser kept for the person, `null` when setup did not start here. */
export function keptPlace(personId: string): SetupPlace | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(personId)) ?? 'null') as {
      step?: unknown
      born?: unknown
    } | null
    if (kept === null || !isStep(kept.step)) return null
    return { step: kept.step, born: typeof kept.born === 'string' ? kept.born : null }
  } catch {
    return null
  }
}

export function keepPlace(personId: string, place: SetupPlace) {
  if (typeof localStorage !== 'undefined')
    localStorage.setItem(keyOf(personId), JSON.stringify(place))
}

export function forgetPlace(personId: string) {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(keyOf(personId))
}
