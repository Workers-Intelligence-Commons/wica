import { drawBody } from './body.ts'
import { cut, grow, move, place, rotatePoint, type Point, type Scrap } from './geometry.ts'
import type { State } from './gestures.ts'
import {
  BASE_PARTS,
  drawBandana,
  DECORATION_SHAPES,
  HATS,
  HOUSE_PARTS,
  PALETTES,
  partsWorn,
  type Parts,
  type Wears,
} from './parts.ts'
import { type Token } from './tokens.ts'

export interface CrabOptions {
  // Height in pixels. At 40 and under the crab is drawn in its avatar cut.
  size?: number
  // `still` is the crab at rest; `card` raises the claws to hold up a blank
  // card above the head, for the house crab's words; `hold` raises them the same
  // way with no card, for a card the page draws itself, as tall as its text.
  pose?: 'still' | 'card' | 'hold'
  // What the agent is doing, at rest without one. A crab that changes state is
  // given one all the time, `rest` included, because every state shares one
  // frame, with the room its gestures take. The house crab and a raised pose
  // have no state.
  state?: State
  // The house crab, Wica itself: fixed, the seed is ignored.
  house?: boolean
  // A crab cut from white paper, with no hat, no colour and no decoration yet:
  // a Wicamarade that does not exist. The seed is ignored.
  blank?: boolean
  // The bare base crab, without parts: for documentation only.
  base?: boolean
  // Drawn on its own scrap of paper, for a ground cut from one of the
  // crab's inks, such as the ochre strip of the current row of a list, on
  // which its ochre or red pieces would vanish.
  scrap?: boolean
  // What someone chose for this crab, over what its id draws. The house crab,
  // the blank one and the base crab never wear it.
  wears?: Wears
  // A bandana tied round the head, under the hat: the agent goes ahead without
  // asking its person. The house crab, the blank one and the base crab never
  // wear it.
  bandana?: boolean
  // Accessible name. Without one the drawing is hidden from screen readers,
  // for when the name is written beside it, as with the Mark.
  label?: string
}

export interface CrabDrawing {
  viewBox: string
  // Cut from white paper: the page keeps it light in the dark theme too.
  blank: boolean
  width: number
  height: number
  scraps: Scrap[]
  state?: State
  // The card's box in viewBox units, for the text set on it; card pose only.
  card?: { x: number; y: number; w: number; h: number }
}

const AVATAR_MAX = 40
const FRAME_STILL = { x: -4, y: -8, w: 136, h: 136 }
const FRAME_AVATAR = { x: 2, y: 6, w: 124, h: 118 }
// Every state in one frame, so that the crab keeps its place and its size when
// its state changes.
const FRAME_STATE = { x: -4, y: -10, w: 142, h: 134 }
const FRAME_CARD = { x: -2, y: -92, w: 132, h: 216 }
const FRAME_HOLD = { x: -2, y: -20, w: 132, h: 144 }
// The card the house crab holds up, in the frame of the card pose.
export const CARD = { x: 6, y: -84, w: 116, h: 70 }
// The house crab rests tilted by tilt-3; its card stays at tilt-1, so the
// text on it is never turned further.
const LEAN = -4
const CARD_TILT = -1

// Draws a crab as scraps of tokens. Pure: the same arguments always give the
// same drawing. crab() and the Crab component both draw from it.
export function drawCrab(seed: string, options: CrabOptions = {}): CrabDrawing {
  const size = options.size ?? 128
  const card = options.pose === 'card'
  const raised = card || options.pose === 'hold'
  const small = size <= AVATAR_MAX && !raised
  const house = options.house ?? false
  const parts: Parts = house
    ? HOUSE_PARTS
    : options.base || options.blank
      ? BASE_PARTS
      : partsWorn(seed, options.wears)
  const palette = PALETTES[parts.palette]!
  const state = house || raised ? undefined : options.state
  const body = drawBody({
    palette,
    small,
    house,
    gaze: parts.gaze,
    card: raised,
    state: state ?? 'rest',
  })
  let scraps = body.scraps
  const a = body.anchors

  // decoration
  if (parts.decoration !== 'none') {
    const shape = DECORATION_SHAPES[parts.decoration]
    // marks on the shell follow the rules for marks on a fill; on paper
    // any of the inks goes.
    const onShell: Token =
      palette.shell === 'red'
        ? parts.palette % 2
          ? 'on-red'
          : 'ochre'
        : parts.palette % 2
          ? 'on-ochre'
          : 'red'
    const onPaper: Token = parts.hatInk === 'ink' ? 'red' : parts.hatInk
    const second: Token = onPaper === 'ochre' ? 'red' : 'ochre'
    for (const s of shape.draw(a, small ? 1.35 : 1)) {
      scraps.push({
        token: shape.on === 'shell' ? onShell : s.second ? second : onPaper,
        points: s.points,
        ...(parts.decoration === 'flower' && a.hand.part ? { part: a.hand.part } : {}),
      })
    }
  }
  scraps.push(...body.front)

  if (options.bandana && !house && !options.blank && !options.base)
    scraps.push(...drawBandana(parts.hatInk, small))

  // hat
  if (parts.hat !== 'none') {
    const band: Token = house
      ? 'red'
      : parts.hatInk === 'ochre'
        ? 'red'
        : parts.hatInk === 'red'
          ? 'ochre'
          : 'red-soft'
    for (const s of HATS[parts.hat]) {
      scraps.push({
        token: s.role === 'main' ? parts.hatInk : band,
        points: place(s.points, a.hat.x, a.hat.y, a.hat.w / 40, parts.hatTilt),
        part: 'hat',
      })
    }
  }

  if (options.blank) scraps = inPaper(scraps, small)

  if (house)
    scraps = scraps.map((s) => ({
      ...s,
      points: s.points.map((p) => rotatePoint(p, LEAN, 64, 80)),
    }))

  if (card) {
    const k = CARD
    const sheet = cut(
      [
        [k.x, k.y + 1],
        [k.x + k.w, k.y],
        [k.x + k.w - 0.5, k.y + k.h],
        [k.x + 0.5, k.y + k.h - 0.5],
      ],
      'card',
      0.8,
    )
    const turn = (pts: readonly Point[]) =>
      pts.map((p) => rotatePoint(p, CARD_TILT, k.x + k.w / 2, k.y + k.h / 2))
    // paper-raised like every card of the design system, lifted off the
    // paper by a misprint in ochre
    scraps = [
      { token: 'ochre', points: turn(move(sheet, 4, 4)) },
      { token: 'paper-raised', points: turn(sheet), part: 'card' },
      ...scraps,
    ]
  }

  const f = card
    ? FRAME_CARD
    : raised
      ? FRAME_HOLD
      : state
        ? FRAME_STATE
        : small
          ? FRAME_AVATAR
          : FRAME_STILL
  if (options.scrap) {
    // Its top runs past the frame, so a hat reaching the top stays on paper;
    // its other edges are cut by hand inside the frame.
    const paper = cut(
      [
        [f.x + 0.5, f.y - 3],
        [f.x + f.w - 0.5, f.y - 3],
        [f.x + f.w - 1, f.y + f.h - 1],
        [f.x + 1, f.y + f.h - 0.5],
      ],
      'scrap',
      1,
    )
    scraps = [{ token: 'paper', points: paper }, ...scraps]
  }
  return {
    viewBox: `${f.x} ${f.y} ${f.w} ${f.h}`,
    width: Math.round((size * f.w) / f.h),
    height: size,
    scraps,
    blank: options.blank ?? false,
    ...(state ? { state } : {}),
    ...(card ? { card: { ...CARD } } : {}),
  }
}

// A crab's scraps as white paper: every coloured scrap turns to paper over a
// scrap of line-strong a little larger, which keeps its outline readable on
// any ground. Only its gaze and its mouth stay in ink, and it has no cheeks,
// which are a colour.
function inPaper(scraps: readonly Scrap[], small: boolean): Scrap[] {
  const edge = small ? 2.4 : 1.4
  return scraps
    .filter((s) => s.token !== 'red-soft')
    .flatMap((s): Scrap[] => {
      if (s.part === 'pupil' || s.part === 'mouth') return [{ ...s, token: 'ink' }]
      const paper: Scrap = { ...s, token: 'paper-raised' }
      // The light in an eye is too small for an outline.
      const xs = s.points.map(([x]) => x)
      if (Math.max(...xs) - Math.min(...xs) < 5) return [paper]
      return [{ ...paper, token: 'line-strong', points: grow(s.points, edge) }, paper]
    })
}

// The class of a scrap with a part name, for the page's animations.
export const partClass = (part: string) => `wica-crab-${part}`

// The classes of a drawing, for the page's styles.
export const crabClass = (d: CrabDrawing) => (d.blank ? 'wica-crab wica-crab-blank' : 'wica-crab')

export function pointsAttr(points: readonly Point[]): string {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

// The crab as an SVG string. Each scrap is filled with its token's CSS
// variable, so the crab follows the theme of the page it is put in. Give
// `resolve` to fill with fixed colours instead, for a file that stands alone.
export function crab(
  seed: string,
  options: CrabOptions = {},
  resolve: (token: Token) => string = (t) => `var(--${t})`,
): string {
  const d = drawCrab(seed, options)
  const access = options.label
    ? ` role="img" aria-label="${escapeAttr(options.label)}"`
    : ` aria-hidden="true"`
  const data = d.card ? ` data-card="${d.card.x} ${d.card.y} ${d.card.w} ${d.card.h}"` : ''
  const state = d.state ? ` data-state="${d.state}"` : ''
  const body = d.scraps
    .map(
      (s) =>
        `<polygon${s.part ? ` class="${partClass(s.part)}"` : ''} fill="${resolve(s.token)}" points="${pointsAttr(s.points)}"/>`,
    )
    .join('')
  return `<svg class="${crabClass(d)}" xmlns="http://www.w3.org/2000/svg" viewBox="${d.viewBox}" width="${d.width}" height="${d.height}"${access}${data}${state}>${body}</svg>`
}

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}
