// What a conversation's thread says around its crab (ADR 0057): the date between two
// conversations, and the silly thoughts of a crab asleep or on a break. The thoughts are written
// here, so no model is called to think them. Pure.

import { PAUSES, type Pause } from '@workers-intelligence-commons/wica-crab'
import { clock, dates } from '../language/format.ts'
import { say } from '../language/i18n.ts'

/** The date and time a conversation of the thread began, as its separator reads it. */
export function dayWords(at: Date): string {
  return `${weekday(at)}, ${clock(at)}`
}
const weekday = dates({ weekday: 'long', day: 'numeric', month: 'long' })

/** What a crab asleep thinks, each named as the texts `conversation:thought_…` do. */
const ASLEEP = ['asleep1', 'asleep2', 'asleep3', 'asleep4'] as const

/** What a crab thinks during one activity of its break, and only then. */
const DURING = {
  gum: ['gum1', 'gum2'],
  yoyo: ['yoyo1', 'yoyo2'],
  juggle: ['juggle1', 'juggle2'],
  plane: ['plane1', 'plane2'],
} as const satisfies Record<Pause, readonly string[]>

/** What a crab thinks during any break. */
const ANY_BREAK = ['break1', 'break2', 'break3', 'break4'] as const

/** The thoughts a crab may have, asleep or during the activity of its break. */
export const thoughtsOf = (doing: 'asleep' | Pause): readonly string[] =>
  (doing === 'asleep' ? ASLEEP : [...DURING[doing], ...ANY_BREAK]).map((name) =>
    say(`conversation:thought_${name}`),
  )

/** One of `choices`, drawn by `random`, a number from 0 included to 1 excluded. */
export const drawn = <A>(choices: readonly A[], random: number): A =>
  choices[Math.min(choices.length - 1, Math.floor(random * choices.length))] as A

/** The activity of a break, drawn by `random`. */
export const pauseOf = (random: number): Pause => drawn(PAUSES, random)
