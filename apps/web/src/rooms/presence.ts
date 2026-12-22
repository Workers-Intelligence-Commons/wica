// What a Wicamarade is doing, as the dot beside its crab says it (the wica-interface skill, "The
// Wicamarades' crabs and their presence"): its shape changes with the state, so that colour is
// never alone, and none of the shapes is a status glyph of the design system.

export type Presence = 'waiting' | 'working' | 'stopped' | 'idle'

/** The word of each state, for the dot's tooltip and accessible name. */
export const PRESENCE_WORDS: Readonly<Record<Presence, string>> = {
  waiting: 'Waits for you',
  working: 'Working',
  stopped: 'On a break',
  idle: 'Idle',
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
