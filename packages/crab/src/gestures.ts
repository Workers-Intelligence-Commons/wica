// What a crab does while its agent works, thinks, waits and so on: where its right claw is, how it
// looks, and the scraps it takes up. The body, the hat and the colours are the same in every state.
import { bar, cut, mirror, move, ngon, type Point } from './geometry.ts'
import type { Palette } from './parts.ts'
import type { Token } from './tokens.ts'

/**
 * What a crab does while its person paused it (ADR 0057): one silly thing, drawn at random when
 * the pause begins.
 */
export const PAUSES = ['gum', 'yoyo', 'juggle', 'plane'] as const
export type Pause = (typeof PAUSES)[number]

export const STATES = [
  'rest',
  'working',
  'thinking',
  'reading',
  'waiting',
  'done',
  'failed',
  'asleep',
  ...PAUSES,
] as const
export type State = (typeof STATES)[number]

/** `part` names a scrap an animation may look for. */
export type Add = (token: Token, points: readonly Point[], part?: string) => void

export interface Gesture {
  /** Where each claw is: on the ground, raised, or drawn by `front`. */
  left: 'rest' | 'raised' | 'away'
  right: 'rest' | 'raised' | 'away'
  /** Open eyes look up (negative) or down by `look`, and `gaze` replaces the crab's own. */
  eyes: { look: number; gaze?: -1 | 0 | 1 } | 'happy' | 'shut'
  mouth: 'open' | 'smile' | 'small' | 'frown'
  /** Where the crab holds a flower. */
  hand: { x: number; y: number; part?: string }
  /** What floats beside the crab at rest goes to its other side when the gesture needs the air. */
  air: 'right' | 'left'
  /** Scraps behind the claws. */
  behind?: (add: Add, palette: Palette, small: boolean) => void
  /** Scraps over the whole crab, decoration included. */
  front?: (add: Add, palette: Palette, amp: number) => void
}

const AHEAD = { look: 0.12 }
const GROUND_HAND = { x: 112, y: 88 }

/** The claws raised in front of the right side, mirrored from the left like every claw. */
export const raisedRight = (claws: {
  arm: readonly Point[]
  mitten: readonly Point[]
  finger: readonly Point[]
}) => ({
  arm: bar(36, 74, 21, 52, 8, 7),
  mitten: move(claws.mitten, -3, 26),
  finger: move(claws.finger, -3, 26),
})

/** One Z of sleep, its top left corner at x, y. */
const z = (x: number, y: number, s: number): Point[] => [
  [x, y],
  [x + 10 * s, y],
  [x + 10 * s, y + 3 * s],
  [x + 4.6 * s, y + 9 * s],
  [x + 10 * s, y + 9 * s],
  [x + 10 * s, y + 12 * s],
  [x, y + 12 * s],
  [x, y + 9 * s],
  [x + 5.4 * s, y + 3 * s],
  [x, y + 3 * s],
]

const REST: Gesture = {
  left: 'rest',
  right: 'rest',
  eyes: AHEAD,
  mouth: 'open',
  hand: GROUND_HAND,
  air: 'right',
}

export const GESTURES: Record<State, Gesture> = {
  rest: REST,
  // A hammer, held behind the raised claw.
  working: {
    ...REST,
    right: 'raised',
    hand: { x: 111, y: 54, part: 'swing' },
    air: 'left',
    behind: (add, palette, small) => {
      add('ink', bar(107, 46, 117, 4, small ? 6 : 5), 'swing')
      add(
        palette.claws === 'red' ? 'ochre' : 'red',
        [
          [103, -4],
          [130, 3],
          [127, 16],
          [100, 9],
        ],
        'swing',
      )
    },
  },
  // The right claw at the chin, eyes up, and three scraps of thought that grow.
  thinking: {
    ...REST,
    right: 'away',
    eyes: { look: -0.34, gaze: 1 },
    mouth: 'small',
    hand: { x: 128 - GROUND_HAND.x, y: GROUND_HAND.y },
    air: 'left',
    front: (add, palette, amp) => {
      add(palette.claws, bar(97, 88, 84, 82, 8, 7))
      add('paper', ngon(77, 81, 12, 10, 8))
      const claw: Point[] = [
        [68, 78],
        [76, 72],
        [86, 75],
        [88, 84],
        [82, 90],
        [72, 88],
      ]
      add(palette.claws, cut(claw, 'chin', amp))
      add('ink', ngon(101, 33, 3.6, 3.6, 6), 'rise1')
      add('ink', ngon(110, 22, 5.4, 5.2, 7), 'rise2')
      add('ink', ngon(121, 7, 8.4, 8, 8), 'rise3')
    },
  },
  // A sheet held in both claws, eyes down on it.
  reading: {
    ...REST,
    left: 'away',
    right: 'away',
    eyes: { look: 0.3, gaze: 0 },
    mouth: 'small',
    hand: { x: 100, y: 88 },
    front: (add, palette) => {
      add('ink', [
        [33, 81],
        [96, 79],
        [97, 117],
        [34, 119],
      ])
      add('paper-raised', [
        [36, 84],
        [93, 82],
        [94, 114],
        [37, 116],
      ])
      for (const [y, w] of [
        [90, 42],
        [98, 46],
        [106, 30],
      ] as const)
        add('line-strong', bar(44, y, 44 + w, y - 1, 3.4))
      const claw: Point[] = [
        [24, 92],
        [34, 88],
        [41, 94],
        [40, 104],
        [32, 109],
        [24, 104],
      ]
      add(palette.claws, claw)
      add(palette.claws, move(mirror(claw), 2, -1))
    },
  },
  // The raised claw waves, with two marks beside it.
  waiting: {
    ...REST,
    right: 'raised',
    hand: { x: 111, y: 54, part: 'swing' },
    air: 'left',
    front: (add) => {
      add('red', bar(125, 34, 130, 28, 5), 'mark')
      add('red', bar(126, 46, 133, 45, 5), 'mark')
    },
  },
  done: { ...REST, eyes: 'happy', mouth: 'smile' },
  // A drop beside the head.
  failed: {
    ...REST,
    eyes: { look: 0.12, gaze: 0 },
    mouth: 'frown',
    air: 'left',
    front: (add) =>
      add('red', [
        [104, 22],
        [110, 34],
        [108, 41],
        [101, 42],
        [97, 36],
        [99, 29],
      ]),
  },
  asleep: {
    ...REST,
    eyes: 'shut',
    mouth: 'small',
    air: 'left',
    front: (add) => {
      add('ink', z(101, 20, 1), 'rise1')
      add('ink', z(115, 0, 1.5), 'rise2')
    },
  },
  // A bubble of gum, grown in front of the mouth.
  gum: {
    ...REST,
    air: 'left',
    front: (add, palette) => {
      add(palette.shell === 'red' ? 'ochre' : 'red', ngon(64, 80, 17, 16, 14), 'bubble')
      add('paper-raised', bar(54, 76, 58, 70, 4), 'bubble')
    },
  },
  // A yo-yo that goes down and up from the raised claw, eyes on it.
  yoyo: {
    ...REST,
    right: 'raised',
    eyes: { look: 0.35, gaze: 1 },
    hand: { x: 111, y: 54 },
    air: 'left',
    front: (add) => {
      add('ink', bar(114, 40, 120, 88, 1.8), 'string')
      add('red', ngon(120, 96, 10, 10, 10), 'toy')
      add('ochre', ngon(120, 96, 4, 4, 7), 'toy')
    },
  },
  // Both claws up, three balls in the air, eyes up.
  juggle: {
    ...REST,
    left: 'raised',
    right: 'raised',
    eyes: { look: -0.34, gaze: 0 },
    hand: { x: 111, y: 54 },
    front: (add) => {
      add('red', ngon(22, -2, 7, 7, 8), 'ball')
      add('ochre', ngon(44, -2, 6, 6, 8), 'ball')
      add('ink', ngon(96, -3, 7, 7, 8), 'ball')
    },
  },
  // A paper plane, let go from the raised claw.
  plane: {
    ...REST,
    right: 'raised',
    eyes: { look: -0.34, gaze: 1 },
    hand: { x: 111, y: 54 },
    air: 'left',
    front: (add) => {
      add(
        'ink',
        [
          [88, 8],
          [136, -8],
          [118, 20],
          [110, 12],
        ],
        'plane',
      )
      add(
        'paper-raised',
        [
          [93, 8],
          [129, -4],
          [110, 10],
        ],
        'plane',
      )
    },
  },
}
