// What each part of the screen is, as the house crab holds it up when the person asks (the
// wica-interface skill, "The house crab"). A part names its explanation with `data-explain`; a click
// on it while the person asks finds the nearest one around what they clicked, so a whole region,
// such as the rail, explains whatever inside it has no text of its own.

import { explain } from '../language/en/explain.ts'
import { say } from '../language/i18n.ts'

/** The most a card holds: five short lines on the crab's card. */
export const EXPLANATION_MAX = 100

/** What each part is, in the language the others are translated from (`language/en/explain.ts`). */
export const EXPLANATIONS = explain

export type ExplanationKey = keyof typeof EXPLANATIONS

/** The explanation of a key read from the page, `null` for a key Wica does not know. */
export const explanationOf = (key: string | null | undefined): string | null =>
  key !== null && key !== undefined && Object.hasOwn(EXPLANATIONS, key)
    ? say(`explain:${key as ExplanationKey}`)
    : null

/**
 * The parts that are whole regions: what they say is true of the region, not of a button inside
 * it. A button there with no explanation of its own is explained by its own words instead.
 */
const REGIONS: ReadonlySet<string> = new Set<ExplanationKey>([
  'rail',
  'rooms',
  'hall',
  'pile',
  'wall',
  'back-room',
  'shelf',
  'conversation',
  'settings-room',
  'trash-room',
])

export const isRegion = (key: string | null | undefined): boolean =>
  key !== null && key !== undefined && REGIONS.has(key)

/** The words of a button as the card holds them: a sentence, cut to what the card takes. */
export function wordsOf(label: string): string | null {
  const words = label.replaceAll(/\s+/gu, ' ').trim()
  if (words === '') return null
  if (words.length >= EXPLANATION_MAX) return `${words.slice(0, EXPLANATION_MAX - 1).trimEnd()}…`
  return /[.?!…]$/u.test(words) ? words : `${words}.`
}

/** The attribute that names a part's explanation, as React Native for Web writes `dataSet`. */
export const explains = (key: ExplanationKey) => ({ dataSet: { explain: key } })
