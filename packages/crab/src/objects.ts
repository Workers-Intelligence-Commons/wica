import { arcBand, bar, cut, grow, ngon, rotatePoint, type Point, type Scrap } from './geometry.ts'
import type { Token } from './tokens.ts'

// The objects of a room, cut in paper like the crabs. Each is drawn in the same
// frame, 96 wide and 108 high, whose bottom is the ground: what stands has its
// feet there, and what hangs stays above it.
export const OBJECT_FRAME = { w: 96, h: 108 } as const

export const OBJECT_NAMES = [
  'plant',
  'lamp',
  'books',
  'teapot',
  'record_player',
  'poster',
  'window',
  'clock',
] as const
export type ObjectName = (typeof OBJECT_NAMES)[number]

const scrap = (token: Token, points: readonly Point[]): Scrap => ({ token, points })

// A leaf from its stalk to its tip, `w` wide where it is widest.
function leaf(x1: number, y1: number, x2: number, y2: number, w: number): Point[] {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const nx = (-(y2 - y1) / len) * (w / 2)
  const ny = ((x2 - x1) / len) * (w / 2)
  const at = (t: number, side: number): Point => [
    x1 + (x2 - x1) * t + nx * side,
    y1 + (y2 - y1) * t + ny * side,
  ]
  return [at(0, 0), at(0.35, 0.85), at(0.6, 1), at(1, 0), at(0.62, -0.9), at(0.3, -0.8)]
}

const turned = (points: readonly Point[], deg: number, x: number, y: number) =>
  points.map((p) => rotatePoint(p, deg, x, y))

const box = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y + 0.8],
  [x + w, y],
  [x + w - 0.8, y + h],
  [x + 0.8, y + h - 0.6],
]

const DRAWN: Record<ObjectName, readonly Scrap[]> = {
  plant: [
    scrap('ink', leaf(46, 74, 12, 44, 17)),
    scrap('ink', leaf(50, 74, 86, 40, 17)),
    scrap('ink', leaf(46, 74, 27, 14, 18)),
    scrap('ink', leaf(50, 74, 67, 10, 18)),
    scrap('red', leaf(48, 74, 47, 24, 13)),
    scrap('ochre', [
      [29, 80],
      [67, 79],
      [61, 107],
      [35, 108],
    ]),
    scrap('red', [
      [24, 71],
      [72, 70],
      [70, 82],
      [26, 83],
    ]),
  ],
  lamp: [
    scrap('ink', bar(48, 40, 48, 104, 4.5)),
    scrap('ink', [
      [28, 101],
      [68, 100],
      [72, 108],
      [24, 108],
    ]),
    scrap('ochre', [
      [31, 44],
      [65, 43],
      [60, 53],
      [36, 54],
    ]),
    scrap('red', [
      [32, 8],
      [64, 7],
      [80, 45],
      [16, 47],
    ]),
    scrap('on-red', [
      [21, 38],
      [75, 36],
      [77, 40.5],
      [19, 42.5],
    ]),
    scrap('ink', bar(68, 45, 68, 61, 1.8)),
    scrap('ochre', box(65, 60, 6.5, 6.5)),
  ],
  books: [
    scrap('ink', box(8, 40, 17, 68)),
    scrap('ochre', box(11, 50, 11, 7)),
    scrap('ochre', box(11, 91, 11, 4)),
    scrap('red', box(26, 51, 14, 57)),
    scrap('on-red', box(29, 60, 8, 15)),
    scrap('ochre', box(41, 33, 15, 75)),
    scrap('on-ochre', box(44, 43, 9, 4)),
    scrap('on-ochre', box(44, 51, 9, 4)),
    scrap('on-ochre', box(44, 94, 9, 4)),
    ...[
      scrap('red', box(63, 42, 15, 66)),
      scrap('on-red', box(66, 51, 9, 5)),
      scrap('on-red', box(66, 92, 9, 5)),
    ].map((s) => ({ ...s, points: turned(s.points, -13, 78, 108) })),
  ],
  teapot: [
    scrap('ink', bar(26, 84, 20, 108, 6)),
    scrap('ink', bar(70, 84, 76, 108, 6)),
    scrap('ink', [
      [12, 77],
      [84, 76],
      [82, 86],
      [14, 87],
    ]),
    scrap('ink', arcBand(68, 53, 17, 16, 11, 10, -100, 100, 6, 0)),
    scrap('ochre', [
      [32, 58],
      [14, 38],
      [7, 41],
      [12, 48],
      [29, 72],
    ]),
    scrap('ochre', [
      [34, 36],
      [62, 35],
      [73, 50],
      [71, 67],
      [62, 77],
      [34, 77.5],
      [25, 67],
      [24, 51],
    ]),
    scrap('red', [
      [24.5, 53],
      [73, 51],
      [72.5, 60],
      [24.5, 62],
    ]),
    scrap('red', [
      [32, 37],
      [36, 29],
      [60, 28],
      [65, 36],
    ]),
    scrap('ink', box(44.5, 20.5, 8, 8)),
  ],
  record_player: [
    scrap('ink', [
      [44, 70],
      [60, 46],
      [66, 50],
      [51, 76],
    ]),
    scrap('ochre', [
      [62, 53],
      [54, 44],
      [16, 40],
      [10, 24],
      [24, 7],
      [46, 3],
      [58, 14],
      [66, 44],
    ]),
    scrap('red', [
      [14, 37],
      [10, 24],
      [24, 7],
      [46, 3],
      [57, 13],
      [46, 27],
      [31, 37],
    ]),
    scrap('ink', [
      [27, 27],
      [34, 16],
      [45, 13],
      [43, 22],
      [35, 29],
    ]),
    scrap('ink', [
      [22, 74],
      [78, 73],
      [80, 79],
      [20, 80],
    ]),
    scrap('red', [
      [16, 80],
      [83, 79],
      [85, 102],
      [14, 103],
    ]),
    scrap('ink', [
      [10, 101],
      [88, 100],
      [90, 108],
      [8, 108],
    ]),
    scrap('ochre', ngon(50, 91, 7, 7, 8)),
    scrap('ink', bar(84, 90, 93, 90, 3)),
    scrap('ink', bar(92, 91, 92, 80, 3)),
  ],
  poster: [
    scrap('line-strong', turned(box(13, 9, 70, 86), -2, 48, 50)),
    scrap('paper-raised', turned(box(15, 11, 66, 82), -2, 48, 50)),
    scrap('ochre', ngon(50, 40, 18, 18, 11)),
    scrap('red', [
      [21, 69],
      [36, 45],
      [47, 59],
      [55, 50],
      [78, 67],
      [79, 73],
      [21, 75],
    ]),
    scrap('ink', turned(box(21, 76, 56, 5), -2, 48, 50)),
    scrap('ink', turned(box(21, 84, 34, 3.5), -2, 48, 50)),
    scrap('ink', box(43, 7, 9, 8)),
  ],
  window: [
    scrap('ink', box(12, 10, 72, 80)),
    scrap('paper-raised', box(18, 16, 28, 31)),
    scrap('paper-raised', box(51, 16, 27, 31)),
    scrap('paper-raised', box(18, 52, 28, 32)),
    scrap('paper-raised', box(51, 52, 27, 32)),
    scrap('ochre', ngon(64, 31, 9, 9, 9)),
    scrap('red', [
      [51, 69],
      [63, 61],
      [78, 70],
      [77.5, 84],
      [51.5, 84],
    ]),
    scrap('red', [
      [18, 74],
      [32, 66],
      [46, 69],
      [45.5, 84],
      [18.5, 84],
    ]),
    scrap('red', [
      [6, 6],
      [29, 5],
      [25, 34],
      [13, 62],
      [5, 63],
    ]),
    scrap('red', [
      [67, 5],
      [90, 4],
      [91, 61],
      [83, 61],
      [71, 33],
    ]),
    scrap('ink', bar(1, 6, 95, 4.5, 4)),
    scrap('ink', [
      [7, 89],
      [89, 88],
      [87, 96],
      [9, 97],
    ]),
  ],
  clock: [
    scrap('ink', ngon(48, 48, 36, 36, 12)),
    scrap('paper-raised', ngon(48, 48, 29, 29, 12)),
    ...[0, 90, 180, 270].map((deg) => scrap('ink', turned(box(46.3, 22, 3.6, 7), deg, 48, 48))),
    scrap('red', bar(48, 50, 34, 37, 5, 3.4)),
    scrap('red', bar(48, 50, 64, 31, 4.4, 2.8)),
    scrap('ochre', ngon(48, 48.5, 5, 5, 7)),
  ],
}

// How far the paper an object is glued on runs past it.
const EDGE = 2.6

// An object as scraps of tokens. Every one lies on a paper cut a little larger,
// which keeps its outline readable on a wall of any ink and is not seen on a
// wall of bare paper.
export function drawObject(name: ObjectName): readonly Scrap[] {
  const scraps = DRAWN[name].map((s, i) => ({ ...s, points: cut(s.points, `${name}${i}`, 0.6) }))
  return [...scraps.map((s) => scrap('paper', grow(s.points, EDGE))), ...scraps]
}
