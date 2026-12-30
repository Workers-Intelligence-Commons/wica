// Where someone speaks in a sound (ADR 0106), found from its level alone, against the noise of the
// room. Pure: the whole stretch is judged again each time, so what the noise turns out to be corrects
// what was taken for a voice before.

/**
 * How long a silence ends what the person says, in seconds. It is long on purpose: someone who
 * speaks slowly and with effort stops for a while between two words.
 */
export const SILENCE_SECONDS = 3

/** How far back the noise of the room is looked for, in seconds. */
export const ROOM_SECONDS = 10
/** The part of those seconds that is quieter than any voice: the gaps between the words. */
const QUIETEST = 0.05
/** How far over the noise a voice is, in decibels. */
const OVER_NOISE = 10
/** The noise of the quietest room, in decibels under the loudest sound a microphone gives. */
const QUIET_ROOM = -65
/** A shorter sound is a knock or a key, in seconds. */
const SHORTEST = 0.15
/** A voice rises and falls by more than this, in decibels, where a machine hums. */
const MOVES = 6

/** The level of some samples, in decibels: 0 is the loudest. */
export function levelOf(samples: Float32Array): number {
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return 10 * Math.log10(sum / samples.length)
}

/** The value under which `part` of `sorted` lies. */
const at = (sorted: readonly number[], part: number) =>
  sorted[Math.floor((sorted.length - 1) * part)] ?? QUIET_ROOM

const rising = (levels: readonly number[]) => levels.toSorted((a, b) => a - b)

/** Where the voice begins and ends in `levels`, of which there are `rate` a second. */
export type Speech = { readonly from: number; readonly to: number }

export function speechIn(levels: readonly number[], rate: number): Speech | null {
  const noise = at(rising(levels.slice(-Math.round(ROOM_SECONDS * rate))), QUIETEST)
  const voice = Math.max(noise, QUIET_ROOM) + OVER_NOISE
  const voiced: number[] = []
  let from = -1
  let to = 0
  let began = 0
  for (let i = 0; i <= levels.length; i++) {
    const level = levels[i]
    if (level !== undefined && level > voice) continue
    if (i - began >= SHORTEST * rate) {
      if (from === -1) from = began
      to = i
      for (let each = began; each < i; each++) voiced.push(levels[each]!)
    }
    began = i + 1
  }
  const sorted = rising(voiced)
  return at(sorted, 0.9) - at(sorted, 0.1) < MOVES ? null : { from, to }
}
