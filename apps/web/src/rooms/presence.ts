// What a Wicamarade is doing, as the dot beside its crab says it (the wica-interface skill, "The
// Wicamarades' crabs and their presence"): its shape changes with the state, so that colour is
// never alone, and none of the shapes is a status glyph of the design system.

import { say } from '../language/i18n.ts'

export type Presence = 'waiting' | 'working' | 'stopped' | 'idle'

/** The word of each state, for the dot's tooltip and accessible name. */
export const PRESENCE_WORDS: Readonly<Record<Presence, string>> = {
  get waiting() {
    return say('rooms:presenceWaiting')
  },
  get working() {
    return say('rooms:presenceWorking')
  },
  get stopped() {
    return say('rooms:presenceStopped')
  },
  get idle() {
    return say('rooms:presenceIdle')
  },
}

/** A request of the Wicamarade comes first, then its work, then whether it was stopped. */
export function presenceOf(state: {
  readonly waiting: boolean
  readonly working: boolean
  readonly stopped: boolean
}): Presence {
  if (state.waiting) return 'waiting'
  if (state.working) return 'working'
  return state.stopped ? 'stopped' : 'idle'
}
