// What a change makes of the sheet of a long errand (ADR 0102): its title and its steps, in the
// order they are done. Pure: `services.ts` reads the sheet, changes it here and writes it back.

import type { SheetStep, StepState } from '@workers-intelligence-commons/wica-client/api'
import type { Sheet } from './port.ts'

export const STEPS_MAX = 60
export const TITLE_MAX = 80
export const NAME_MAX = 120
export const DESCRIPTION_MAX = 2000
/** Things of the shelf one step shows. */
export const THINGS_MAX = 10

export type StepWords = {
  readonly name?: string
  readonly description?: string
  readonly state?: StepState
  readonly things?: readonly string[]
}

/** The sheet with `steps` before the step `before`, or at its end when that one is not there. */
export function withSteps(
  sheet: Sheet,
  steps: readonly SheetStep[],
  before: string | undefined,
): Sheet {
  const at = sheet.steps.findIndex(({ id }) => id === before)
  const place = at === -1 ? sheet.steps.length : at
  return {
    ...sheet,
    steps: [...sheet.steps.slice(0, place), ...steps, ...sheet.steps.slice(place)],
  }
}

/** Who changes a step; `other` when it is neither the owner of the room nor one of their agents. */
export type Changer = { readonly by: SheetStep['by']; readonly other: boolean }

/**
 * Who wrote a step once it was changed. Someone else's words stay theirs: a step they touched is of
 * them until none of its words is.
 */
function writerOf(step: SheetStep, words: StepWords, { by, other }: Changer): SheetStep['by'] {
  const renamed = words.name !== undefined && words.name !== step.name
  const description = words.description ?? step.description
  const retold = description !== step.description
  if (other) return renamed || retold ? by : step.by
  return renamed && (retold || description === '') ? by : step.by
}

/** The sheet once `words` changed the step `id`, moved before `before`; `null` without that step. */
export function withStep(
  sheet: Sheet,
  id: string,
  words: StepWords,
  now: Date,
  changer: Changer,
  before?: string,
): Sheet | null {
  const step = sheet.steps.find((it) => it.id === id)
  if (step === undefined) return null
  const state = words.state ?? step.state
  const changed: SheetStep = {
    ...step,
    ...words,
    by: writerOf(step, words, changer),
    state,
    doneAt: state === 'done' ? (step.doneAt ?? now.toISOString()) : null,
  }
  if (before === undefined || before === id)
    return { ...sheet, steps: sheet.steps.map((it) => (it.id === id ? changed : it)) }
  return withSteps({ ...sheet, steps: sheet.steps.filter((it) => it.id !== id) }, [changed], before)
}

export const withoutStep = (sheet: Sheet, id: string): Sheet | null =>
  sheet.steps.some((it) => it.id === id)
    ? { ...sheet, steps: sheet.steps.filter((it) => it.id !== id) }
    : null
