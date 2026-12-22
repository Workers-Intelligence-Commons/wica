import { arcBand, bar, cut, mirror, move, ngon, type Point, type Scrap } from './geometry.ts'
import { GESTURES, raisedRight, type Add, type Gesture, type State } from './gestures.ts'
import type { Anchors, Palette } from './parts.ts'
import { on, type Token } from './tokens.ts'

export interface BodyOptions {
  palette: Palette
  // The avatar cut, for 24 to 40 px: thicker scraps, no scissor jitter.
  small: boolean
  house: boolean
  gaze: -1 | 0 | 1
  // Both claws raised, to hold a card above the head.
  card: boolean
  state: State
}

export interface Body {
  scraps: Scrap[]
  // What the gesture puts over the crab and its decoration.
  front: Scrap[]
  anchors: Anchors
}

// Shell geometry: a flat round shell in a ring.
const SHELL = { x: 64, y: 76, rx: 35, ry: 20 }
const RING = { x: 64, y: 80, rx: 57, ry: 12, tilt: -6 }
const AIR = 108
const EYES = { lx: 47, rx: 81, y: 43 }

function pair(add: Add, token: Token, points: readonly Point[]) {
  add(token, points)
  add(token, mirror(points))
}

// The claws at rest, left side; the right side is its mirror. They rest on the
// ground beside the shell, tips down, so the whole outline reads as one calm
// shape. Each claw is an arm, a mitten and a finger, with a notch between
// mitten and finger.
const CLAWS = {
  arm: bar(33, 82, 23, 93, 8, 7),
  mitten: [
    [9, 92],
    [25, 89],
    [30, 98],
    [27, 109],
    [21, 117],
    [14, 113],
    [8, 103],
  ] as Point[],
  finger: [
    [29, 110],
    [33, 102],
    [36, 110],
    [33, 118],
    [28, 119],
  ] as Point[],
}

// The claws raised to hold a card above the head, for the card pose.
const CARD_CLAWS = {
  arm: bar(38, 70, 26, 26, 8, 7),
  mitten: move(
    [
      [9, 52],
      [27, 52],
      [32, 41],
      [30, 28],
      [24, 21],
      [16, 25],
      [10, 33],
      [7, 43],
    ],
    0,
    -26,
  ),
  finger: move(
    [
      [30, 25],
      [36, 17],
      [35, 7],
      [29, 8],
      [25, 18],
    ],
    0,
    -26,
  ),
}

const onto =
  (list: Scrap[]): Add =>
  (token, points, part) =>
    list.push(part ? { token, points, part } : { token, points })

export function drawBody(o: BodyOptions): Body {
  const scraps: Scrap[] = []
  const front: Scrap[] = []
  const add = onto(scraps)
  const gesture = GESTURES[o.state]
  const amp = o.small ? 0 : 1
  const k = o.small ? 1.25 : 1
  const p = o.palette
  const ringInk: Token = p.shell === 'red' ? 'ochre' : 'red'
  const rw = o.small ? 7 : 5

  // stubby legs, down and a little apart
  const lw = o.small ? 9 : 7.5
  pair(add, p.legs, cut(bar(43, 89, 35, 104, lw, lw - 2), 'leg0', amp * 0.4))
  pair(add, p.legs, cut(bar(54, 93, 50, 108, lw, lw - 2), 'leg1', amp * 0.4))

  // back half of the ring, behind the shell
  add(
    ringInk,
    arcBand(
      RING.x,
      RING.y,
      RING.rx,
      RING.ry,
      RING.rx - rw,
      RING.ry - rw * 0.6,
      180,
      360,
      14,
      RING.tilt,
    ),
  )

  // claws, behind the shell
  gesture.behind?.(add, p, o.small)
  const low = o.card ? CARD_CLAWS : CLAWS
  const right = gesture.right === 'raised' ? raisedRight(CARD_CLAWS) : low
  for (const name of ['arm', 'mitten', 'finger'] as const) {
    if (gesture.left === 'raised') add(p.claws, cut(raisedRight(CARD_CLAWS)[name], name, amp))
    else if (gesture.left !== 'away') add(p.claws, cut(low[name], name, amp))
    if (gesture.right !== 'away')
      add(
        p.claws,
        mirror(cut(right[name], name, amp)),
        gesture.right === 'raised' ? 'swing' : undefined,
      )
  }

  // short eye stalks
  pair(add, 'ink', bar(56, 62, 53, 50, o.small ? 5.5 : 4))

  // the shell
  add(p.shell, cut(ngon(SHELL.x, SHELL.y, SHELL.rx, SHELL.ry, 16), 'shell', amp))

  // front half of the ring, over the shell
  add(
    ringInk,
    arcBand(
      RING.x,
      RING.y,
      RING.rx,
      RING.ry,
      RING.rx - rw,
      RING.ry - rw * 0.6,
      4,
      176,
      14,
      RING.tilt,
    ),
  )

  // eyes
  const r = o.small ? 13.5 : 12.5
  if (o.house) houseGlasses(add, p, r, o.small)
  else if (typeof gesture.eyes === 'string') closedEyes(add, r, gesture.eyes === 'happy', o.small)
  else bigEyes(add, r, gesture.eyes.gaze ?? o.gaze, gesture.eyes.look, amp)

  // cheeks and mouth
  add('red-soft', ngon(45, 71, 5 * k, 3 * k, 6))
  add('red-soft', ngon(83, 71, 5 * k, 3 * k, 6))
  add(on(p.shell), MOUTHS[o.house ? 'smile' : gesture.mouth](64, 66, k), 'mouth')

  gesture.front?.(onto(front), p, amp)

  return {
    scraps,
    front,
    anchors: {
      hat: { x: 64, y: EYES.y - r * 0.86 + 1, w: o.small ? 54 : 48 },
      neck: { x: 64, y: 94 },
      band: { x: 40, y: 75, w: 48, h: 9 },
      hand: gesture.hand,
      air: { x: gesture.air === 'right' ? AIR : 128 - AIR, y: 24 },
    },
  }
}

// Big friendly eyes: ochre with an on-ochre pupil, which keep their contrast
// in both themes, pasted over a red scrap offset like a misprint so they
// stand out on any ground. No rim: a rim reads as glasses, and dark glasses
// are the house crab's.
function bigEyes(add: Add, r: number, gaze: number, look: number, amp: number) {
  ;[EYES.lx, EYES.rx].forEach((x, i) => {
    const off = r * 0.2
    add(
      'red',
      cut(
        ngon(x + (i ? off : -off) * 0.6, EYES.y + off, r * 0.86, r * 0.86, 9),
        `back${i}`,
        amp * 0.3,
      ),
    )
    add('ochre', cut(ngon(x, EYES.y, r * 0.86, r * 0.86, 9), `white${i}`, amp * 0.25), 'eye')
    const px = x + gaze * r * 0.22
    add('on-ochre', ngon(px, EYES.y + r * look, r * 0.42, r * 0.46, 7), 'pupil')
    add('ochre', ngon(px + r * 0.15, EYES.y + r * (look - 0.24), r * 0.14, r * 0.14, 5))
  })
}

// The same eyes closed: a fold cut upwards when the crab is happy, downwards when it sleeps.
function closedEyes(add: Add, r: number, happy: boolean, small: boolean) {
  const w = small ? 4.4 : 3.2
  const y = EYES.y + (happy ? 3 : 1)
  const bend = happy ? -5 : 4
  for (const x of [EYES.lx, EYES.rx]) {
    add('red', ngon(x, EYES.y + r * 0.2, r * 0.86, r * 0.86, 9))
    add('ochre', ngon(x, EYES.y, r * 0.86, r * 0.86, 9), 'eye')
    add('on-ochre', [
      [x - 7, y],
      [x, y + bend],
      [x + 7, y],
      [x + 7, y + w],
      [x, y + bend + w],
      [x - 7, y + w],
    ])
  }
}

// The house crab's dark glasses: on-ochre lenses, dark in both themes, in
// frames of the shell's ink, with the club lights caught in them.
function houseGlasses(add: Add, p: Palette, r: number, small: boolean) {
  ;[EYES.lx, EYES.rx].forEach((x, i) => {
    add(p.shell, cut(ngon(x, EYES.y, r, r * 0.95, 10), `frame${i}`, small ? 0 : 0.4))
    add('on-ochre', ngon(x, EYES.y + 0.5, r * 0.8, r * 0.66, 8), 'lens')
    add(
      'ochre',
      bar(x - r * 0.5, EYES.y - r * 0.28, x - r * 0.05, EYES.y - r * 0.4, small ? 2.6 : 2),
    )
  })
  add(p.shell, bar(EYES.lx + r * 0.7, EYES.y - 1, EYES.rx - r * 0.7, EYES.y - 1, small ? 4 : 3))
}

// Agents talk: an open mouth.
function openMouth(x: number, y: number, k: number): Point[] {
  return [
    [x - 4 * k, y],
    [x + 4 * k, y - 0.3 * k],
    [x + 2.6 * k, y + 3.6 * k],
    [x, y + 4.6 * k],
    [x - 2.8 * k, y + 3.5 * k],
  ]
}

// The house crab is mute and content: a closed smile. An agent smiles only when it is done.
function smile(x: number, y: number, k: number): Point[] {
  return [
    [x - 7 * k, y - 1 * k],
    [x, y + 3 * k],
    [x + 7 * k, y - 1 * k],
    [x + 7.5 * k, y + 1.2 * k],
    [x, y + 5.5 * k],
    [x - 7.5 * k, y + 1.2 * k],
  ]
}

const MOUTHS: Record<Gesture['mouth'], (x: number, y: number, k: number) => Point[]> = {
  open: openMouth,
  smile,
  small: (x, y, k) => ngon(x, y + 2, 2.6 * k, 2 * k, 6),
  frown: (x, y, k) => smile(x, -y - 5, k).map(([a, b]) => [a, -b] as Point),
}
