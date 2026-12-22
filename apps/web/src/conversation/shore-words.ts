// What a conversation's thread says around its crab (ADR 0057): the date between two
// conversations, and the silly thoughts of a crab asleep or on a break. The thoughts are written
// here, so no model is called to think them. Pure.

import { PAUSES, type Pause } from '@workers-intelligence-commons/wica-crab'

/** The date and time a conversation of the thread began, as its separator reads it. */
export function dayWords(at: Date): string {
  const day = at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return `${day}, ${time}`
}

/** What a crab asleep thinks. */
const ASLEEP = [
  'Five more minutes…',
  'No, you are the shrimp…',
  'Zzz… left claw… zzz…',
  'I filed the ocean under O…',
] as const

/** What a crab thinks during one activity of its break, and only then. */
const DURING: Record<Pause, readonly string[]> = {
  gum: ['Personal record. Nobody saw it.', 'If it pops, I was never here.'],
  yoyo: ['It always comes back. Like Mondays.', 'Down. Up. I could do this job.'],
  juggle: ['Two claws, three balls. Who planned this?', 'Do not clap, I will drop them.'],
  plane: ['It was an important document.', 'Next stop: the other side of the beach.'],
}

/** What a crab thinks during any break. */
const ANY_BREAK = [
  'Do fish know they are wet?',
  'I walk sideways, but I think straight.',
  'This sand is everywhere. Who do I tell?',
  'Is a sandcastle a home office?',
] as const

/** The thoughts a crab may have, asleep or during the activity of its break. */
export const thoughtsOf = (doing: 'asleep' | Pause): readonly string[] =>
  doing === 'asleep' ? ASLEEP : [...DURING[doing], ...ANY_BREAK]

/** One of `choices`, drawn by `random`, a number from 0 included to 1 excluded. */
export const drawn = <A>(choices: readonly A[], random: number): A =>
  choices[Math.min(choices.length - 1, Math.floor(random * choices.length))] as A

/** The activity of a break, drawn by `random`. */
export const pauseOf = (random: number): Pause => drawn(PAUSES, random)
