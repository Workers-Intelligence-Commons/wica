import { bar, cut, random, square, type Point, type Scrap } from './geometry.ts'
import type { Ink, Token } from './tokens.ts'

// ---- palettes ----------------------------------------------------------------

// Which ink goes on the shell, the claws and the legs. The shell is never ink:
// ink turns paper-coloured in the dark theme and the face on it would vanish.
export interface Palette {
  shell: 'red' | 'ochre'
  claws: Ink
  legs: Ink
}

export const PALETTES = [
  { shell: 'red', claws: 'ink', legs: 'ochre' },
  { shell: 'ochre', claws: 'red', legs: 'ink' },
  { shell: 'red', claws: 'ochre', legs: 'ink' },
  { shell: 'ochre', claws: 'ink', legs: 'red' },
] as const satisfies readonly Palette[]

// ---- hats ----------------------------------------------------------------------

// A hat is drawn in a frame 40 wide, its bottom centre at 0,0, y going up
// as negative numbers. `main` scraps take the hat's ink, `band` scraps the
// band's.
export interface HatScrap {
  role: 'main' | 'band'
  points: readonly Point[]
}

export const AGENT_HATS = ['beret', 'cap', 'hardhat', 'antennae', 'propeller', 'tophat'] as const
export type AgentHat = (typeof AGENT_HATS)[number]
// The pork-pie is the house crab's, never an agent's.
export type HatName = AgentHat | 'porkpie'

const main = (points: readonly Point[]): HatScrap => ({ role: 'main', points })
const band = (points: readonly Point[]): HatScrap => ({ role: 'band', points })

export const HATS: Record<HatName, readonly HatScrap[]> = {
  porkpie: [
    main([
      [-22, 0],
      [22, 0.6],
      [21, -4],
      [-21, -4.4],
    ]),
    main([
      [-13, -4.4],
      [13, -4],
      [12, -15],
      [5, -13.5],
      [-5, -13.8],
      [-12, -15],
    ]),
    band([
      [-13.2, -5.6],
      [13.2, -5.2],
      [13, -8.4],
      [-13, -8.8],
    ]),
  ],
  beret: [
    main([
      [-19, -1],
      [-16, -8],
      [-4, -13],
      [10, -12],
      [20, -6],
      [17, 0],
      [-2, 1.5],
    ]),
    band([
      [0, -13],
      [2, -18],
      [5, -17],
      [4, -12.5],
    ]),
  ],
  cap: [
    main([
      [-15, -2],
      [-13, -11],
      [-2, -14],
      [12, -12],
      [16, -3],
    ]),
    band([
      [-17, -1.5],
      [17, -2.5],
      [21, 3],
      [-20, 3.5],
    ]),
    band([
      [-1.5, -14],
      [1.5, -14],
      [1.5, -16.5],
      [-1.5, -16.5],
    ]),
  ],
  hardhat: [
    main([
      [-15, -2.5],
      [-14, -10],
      [-8, -16],
      [8, -16.5],
      [14, -10.5],
      [15, -2.5],
    ]),
    main([
      [-21, 0.5],
      [21, 0],
      [20, -3],
      [-20, -2.5],
    ]),
    band([
      [-2.4, -17],
      [2.4, -17.2],
      [2.4, -4],
      [-2.4, -4],
    ]),
  ],
  antennae: [
    main([
      [-16, 0.5],
      [16, 0],
      [15, -5.5],
      [-15, -5],
    ]),
    main(bar(-8, -5, -14, -19, 2.4)),
    main(bar(8, -5, 14, -19, 2.4)),
    band(square(-14.5, -21, 5.5, 0.6)),
    band(square(14.5, -21, 5.5, 0.6)),
  ],
  propeller: [
    main([
      [-14, 0.5],
      [-13, -7],
      [-6, -12],
      [6, -12.5],
      [13, -7.5],
      [14, 0],
    ]),
    band([
      [-14, -3],
      [14, -3.5],
      [14, -6],
      [-14, -5.5],
    ]),
    main(bar(0, -12, 0, -16.5, 2)),
    band([
      [-13, -16.5],
      [-1, -18],
      [-1, -15.8],
      [-12, -14.5],
    ]),
    band([
      [1, -18.2],
      [13, -20],
      [12, -17.6],
      [1, -16],
    ]),
  ],
  tophat: [
    main([
      [-20, 0.5],
      [20, 0],
      [19, -3.5],
      [-19, -3],
    ]),
    main([
      [-11, -3.5],
      [11, -4],
      [12.5, -27],
      [-12, -26.5],
    ]),
    band([
      [-11.2, -5.5],
      [11.2, -6],
      [11.4, -9.5],
      [-11.4, -9],
    ]),
  ],
}

export const HAT_TILTS = [-6, -3, 0, 3, 6] as const

// ---- bandana -------------------------------------------------------------------

// The bandana of an agent that goes ahead without asking: a band low over the
// eyes, its knot and its two ends in the air on the right. It never takes the
// ink of the hat that sits on it.
export function drawBandana(hatInk: Ink, small: boolean): readonly Scrap[] {
  const token: Token = hatInk === 'red' ? 'ink' : 'red'
  const mark: Token = token === 'red' ? 'on-red' : 'paper'
  const low = small ? 38.5 : 37
  const scrap = (points: readonly Point[], id: string): Scrap => ({
    token,
    points: cut(points, id, small ? 0 : 0.5),
    part: 'bandana',
  })
  return [
    scrap(
      [
        [93, 32],
        [108, 25],
        [113, 32],
        [95, 37],
      ],
      'end0',
    ),
    scrap(
      [
        [93, 34],
        [110, 40],
        [106, 48],
        [92, 38],
      ],
      'end1',
    ),
    scrap(
      [
        [33, 30],
        [64, 27.5],
        [95, 30],
        [95.5, low],
        [64, low - 1.5],
        [32.5, low],
      ],
      'band',
    ),
    scrap(square(94.5, 34, small ? 9 : 7.5, 0.3), 'knot'),
    ...[40, 52, 64, 76, 87].map((x, i): Scrap => ({
      token: mark,
      points: square(x, i % 2 ? 34.6 : 33, small ? 3.2 : 2.4, 0.78),
      part: 'bandana',
    })),
  ]
}

// ---- decorations ---------------------------------------------------------------

export const DECORATIONS = [
  'none',
  'bowtie',
  'scarf',
  'stripes',
  'spots',
  'flower',
  'note',
  'spark',
] as const
export type Decoration = (typeof DECORATIONS)[number]

// Where a part goes on a crab: given by the body, in its 128 x 128 frame.
export interface Anchors {
  hat: { x: number; y: number; w: number }
  neck: { x: number; y: number }
  band: { x: number; y: number; w: number; h: number }
  hand: { x: number; y: number; part?: string }
  air: { x: number; y: number }
}

// A decoration either lies on the shell (its marks follow the ink rules for
// marks on a fill) or floats on the paper beside the crab. `k` grows it for
// the avatar cut. `second` scraps take a second ink, for a flower's heart.
export interface DecorationScrap {
  second?: boolean
  points: readonly Point[]
}
export interface DecorationShape {
  on: 'shell' | 'paper'
  draw(a: Anchors, k: number): readonly DecorationScrap[]
}

const one = (points: readonly Point[]): DecorationScrap => ({ points })

export const DECORATION_SHAPES: Record<Exclude<Decoration, 'none'>, DecorationShape> = {
  bowtie: {
    on: 'shell',
    draw: ({ neck: n }, k) => [
      one([
        [n.x - 12 * k, n.y - 5 * k],
        [n.x - 1, n.y - 1],
        [n.x - 1, n.y + 1.5],
        [n.x - 12 * k, n.y + 6 * k],
      ]),
      one([
        [n.x + 12 * k, n.y - 5.5 * k],
        [n.x + 1, n.y - 1.5],
        [n.x + 1, n.y + 1],
        [n.x + 12 * k, n.y + 5 * k],
      ]),
      one(square(n.x, n.y, 4.5 * k, 0.4)),
    ],
  },
  scarf: {
    on: 'shell',
    draw: ({ neck: n }, k) => [
      one([
        [n.x - 20, n.y - 7],
        [n.x + 20, n.y - 8],
        [n.x + 19, n.y - 1],
        [n.x - 19, n.y - 0.5],
      ]),
      one([
        [n.x + 8, n.y],
        [n.x + 15, n.y],
        [n.x + 18, n.y + 11 * k],
        [n.x + 11, n.y + 12 * k],
      ]),
    ],
  },
  stripes: {
    on: 'shell',
    draw: ({ band: b }, k) => {
      const y1 = b.y + b.h * 0.2
      const y2 = b.y + b.h * 0.75
      return [
        one([
          [b.x + 2, y1],
          [b.x + b.w - 2, y1 - 2],
          [b.x + b.w - 3, y1 + 3.5 * k],
          [b.x + 3, y1 + 5 * k],
        ]),
        one([
          [b.x + 5, y2],
          [b.x + b.w - 5, y2 + 1.5],
          [b.x + b.w - 6, y2 + 5 * k],
          [b.x + 6, y2 + 4.5 * k],
        ]),
      ]
    },
  },
  spots: {
    on: 'shell',
    draw: ({ band: b }, k) => [
      one(square(b.x + 5, b.y + b.h * 0.4, 5 * k, 0.8)),
      one(square(b.x + b.w - 5, b.y + b.h * 0.35, 5 * k, -0.8)),
      one(square(b.x + b.w - 13, b.y + b.h * 0.8, 4 * k, 0.6)),
      one(square(b.x + 13, b.y + b.h * 0.85, 4 * k, -0.6)),
    ],
  },
  flower: {
    on: 'paper',
    draw: ({ hand: h }, k) => {
      const petals: Point[] = []
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 7.5 * k : 3.2 * k
        const t = (i / 10) * Math.PI * 2 - Math.PI / 2
        petals.push([h.x + Math.cos(t) * r, h.y + Math.sin(t) * r])
      }
      return [one(petals), { second: true, points: square(h.x, h.y, 3.5 * k, 0.3) }]
    },
  },
  note: {
    on: 'paper',
    draw: ({ air: a }, k) => [
      one(bar(a.x + 4 * k, a.y - 10 * k, a.x + 4 * k, a.y + 3 * k, 2.4 * k)),
      one(square(a.x, a.y + 4 * k, 8 * k, 1)),
      one([
        [a.x + 5 * k, a.y - 11 * k],
        [a.x + 11 * k, a.y - 6 * k],
        [a.x + 10 * k, a.y - 3 * k],
        [a.x + 5 * k, a.y - 6 * k],
      ]),
    ],
  },
  spark: {
    on: 'paper',
    draw: ({ air: a }, k) => {
      const L = 8 * k
      const w = 2.2 * k
      return [
        one([
          [a.x, a.y - L],
          [a.x + w, a.y - w],
          [a.x + L, a.y],
          [a.x + w, a.y + w],
          [a.x, a.y + L],
          [a.x - w, a.y + w],
          [a.x - L, a.y],
          [a.x - w, a.y - w],
        ]),
      ]
    },
  },
}

// ---- from an id to parts -----------------------------------------------------------

export interface Parts {
  palette: number
  hat: HatName | 'none'
  hatInk: Ink
  hatTilt: number
  decoration: Decoration
  gaze: -1 | 0 | 1
}

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)]!
}

// The parts an agent's crab wears, drawn from its id. The same id always
// gives the same parts. Every agent wears a hat, so none is the bare base
// crab, and none gets the house crab's pork-pie.
export function partsFor(seed: string): Parts {
  const r = random(`wica-crab:${seed}`)
  const palette = Math.floor(r() * PALETTES.length)
  const shell = PALETTES[palette]!.shell
  const hatInks = (['ink', 'red', 'ochre'] as const).filter((x) => x !== shell)
  return {
    palette,
    hat: pick(r, AGENT_HATS),
    hatInk: pick(r, hatInks),
    hatTilt: pick(r, HAT_TILTS),
    decoration: pick(r, DECORATIONS),
    gaze: pick(r, [-1, 0, 1] as const),
  }
}

// ---- what someone chose -----------------------------------------------------------

// The palettes by name, in the order of the list above: the shell, then the claws.
export const PALETTE_NAMES = [
  'red_and_ink',
  'ochre_and_red',
  'red_and_ochre',
  'ochre_and_ink',
] as const
export type PaletteName = (typeof PALETTE_NAMES)[number]

// What someone chose for one crab. What is left out stays as the id draws it.
export interface Wears {
  colours?: PaletteName
  hat?: AgentHat
  hatInk?: Ink
  decoration?: Decoration
}

// The parts of an agent's crab once dressed. Its gaze and the tilt of its hat
// always come from its id. A hat never takes the ink of the shell, on which it
// would vanish: it takes the first of the two others instead.
export function partsWorn(seed: string, wears: Wears = {}): Parts {
  const drawn = partsFor(seed)
  const palette = wears.colours ? PALETTE_NAMES.indexOf(wears.colours) : drawn.palette
  const { shell } = PALETTES[palette]!
  const hatInk = wears.hatInk ?? drawn.hatInk
  return {
    ...drawn,
    palette,
    hat: wears.hat ?? drawn.hat,
    hatInk: hatInk !== shell ? hatInk : 'ink',
    decoration: wears.decoration ?? drawn.decoration,
  }
}

// The house crab: Wica itself. Fixed, never drawn from an id.
export const HOUSE_PARTS: Parts = {
  palette: 0,
  hat: 'porkpie',
  hatInk: 'ink',
  hatTilt: -6,
  decoration: 'none',
  gaze: 0,
}

// The bare base crab every agent shares, without parts: for documentation.
export const BASE_PARTS: Parts = {
  palette: 0,
  hat: 'none',
  hatInk: 'red',
  hatTilt: 0,
  decoration: 'none',
  gaze: 0,
}
