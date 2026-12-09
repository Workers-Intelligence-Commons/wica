import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import {
  AGENT_HATS,
  CARD,
  Crab,
  crab,
  DECORATIONS,
  drawCrab,
  HAT_TILTS,
  HOUSE_PARTS,
  PALETTES,
  partsFor,
  TOKENS,
} from '../src/index.ts'

/** How many scraps of a drawing are the given part. */
const count = (d: ReturnType<typeof drawCrab>, part: string) =>
  d.scraps.filter((s) => s.part === part).length

/** The points of every polygon of an SVG text, in order. */
const points = (svg: string) => [...svg.matchAll(/points="([^"]+)"/g)].map((m) => m[1])

const ids = Array.from({ length: 2000 }, (_, i) => `agt_${i.toString(16).padStart(8, '0')}`)

describe('partsFor', () => {
  test('gives the same parts for the same id', () => {
    for (const id of ids.slice(0, 50)) expect(partsFor(id)).toEqual(partsFor(id))
  })

  test('keeps the parts of known ids, so a crab never changes between releases', () => {
    expect(partsFor('agt_3c6ef362')).toEqual({
      palette: 1,
      hat: 'hardhat',
      hatInk: 'red',
      hatTilt: 3,
      decoration: 'stripes',
      gaze: 0,
    })
    expect(partsFor('agt_daa66d13')).toEqual({
      palette: 0,
      hat: 'propeller',
      hatInk: 'ochre',
      hatTilt: 0,
      decoration: 'spark',
      gaze: 0,
    })
  })

  test('reaches every choice of every part', () => {
    const seen = {
      palette: new Set(),
      hat: new Set(),
      hatTilt: new Set(),
      decoration: new Set(),
      gaze: new Set(),
    }
    for (const id of ids) {
      const p = partsFor(id)
      seen.palette.add(p.palette)
      seen.hat.add(p.hat)
      seen.hatTilt.add(p.hatTilt)
      seen.decoration.add(p.decoration)
      seen.gaze.add(p.gaze)
    }
    expect(seen.palette.size).toBe(PALETTES.length)
    expect([...seen.hat].toSorted()).toEqual([...AGENT_HATS].toSorted())
    expect(seen.hatTilt.size).toBe(HAT_TILTS.length)
    expect(seen.decoration.size).toBe(DECORATIONS.length)
    expect(seen.gaze.size).toBe(3)
  })

  test("never gives an agent the house crab's hat, and always gives a hat", () => {
    for (const id of ids) {
      const p = partsFor(id)
      expect(p.hat).not.toBe('porkpie')
      expect(p.hat).not.toBe('none')
    }
  })

  test("never puts the hat in the shell's ink", () => {
    for (const id of ids) {
      const p = partsFor(id)
      expect(p.hatInk).not.toBe(PALETTES[p.palette]!.shell)
    }
  })
})

describe('crab', () => {
  test('fills every scrap with a token of the design system, never a fixed colour', () => {
    const svg = crab('agt_17156075', { size: 128 })
    expect(svg).not.toMatch(/#[0-9a-f]{3,6}/i)
    const fills = [...svg.matchAll(/fill="var\(--([a-z-]+)\)"/g)].map((m) => m[1] ?? '')
    expect(fills.length).toBeGreaterThan(10)
    for (const f of fills) expect(TOKENS as readonly string[]).toContain(f)
  })

  test('draws the house crab the same whatever the seed', () => {
    expect(crab('a', { house: true })).toBe(crab('b', { house: true }))
  })

  test('gives dark glasses to the house crab and to no agent', () => {
    const house = drawCrab('', { house: true })
    expect(count(house, 'lens')).toBe(2)
    expect(count(house, 'eye')).toBe(0)
    for (const id of ids.slice(0, 300)) {
      const agent = drawCrab(id)
      expect(count(agent, 'lens')).toBe(0)
      expect(count(agent, 'eye')).toBe(2)
    }
  })

  test('draws every pose and size without failing', () => {
    for (const size of [24, 32, 40, 128])
      for (const pose of ['still', 'card'] as const) {
        const d = drawCrab('agt_ca4d5fa2', { size, pose, house: pose === 'card' })
        expect(d.height).toBe(size)
        for (const s of d.scraps)
          for (const [x, y] of s.points) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
      }
  })

  test('uses the avatar cut at 40 px and under', () => {
    expect(drawCrab('x', { size: 40 }).viewBox).not.toBe(drawCrab('x', { size: 41 }).viewBox)
  })

  test("gives the card's box in the card pose", () => {
    const svg = crab('', { house: true, pose: 'card', size: 300 })
    expect(svg).toContain(`data-card="${CARD.x} ${CARD.y} ${CARD.w} ${CARD.h}"`)
    expect(drawCrab('', { house: true }).card).toBeUndefined()
  })

  test('fills with fixed colours when asked, for a file that stands alone', () => {
    const svg = crab('x', {}, (t) => (t === 'red' ? '#c62f26' : '#000000'))
    expect(svg).toContain('fill="#c62f26"')
    expect(svg).not.toContain('var(--')
  })

  test('is hidden from screen readers without a label and named with one', () => {
    expect(crab('x')).toContain('aria-hidden="true"')
    expect(crab('x', { label: 'Agent "Rosa"' })).toContain(
      'role="img" aria-label="Agent &quot;Rosa&quot;"',
    )
  })

  test("keeps the house crab's parts fixed", () => {
    expect(HOUSE_PARTS).toEqual({
      palette: 0,
      hat: 'porkpie',
      hatInk: 'ink',
      hatTilt: -6,
      decoration: 'none',
      gaze: 0,
    })
  })
})

/** Whether a point lies inside a polygon, by counting the edges a ray from it crosses. */
function inside(
  [x, y]: readonly [number, number],
  polygon: readonly (readonly [number, number])[],
) {
  let crossings = 0
  polygon.forEach(([x1, y1], i) => {
    const [x2, y2] = polygon[(i + 1) % polygon.length]!
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) crossings++
  })
  return crossings % 2 === 1
}

describe('a crab on its own scrap of paper', () => {
  test('keeps every piece it shows on paper, so none vanishes on a ground of its inks', () => {
    for (const size of [24, 40, 128]) {
      for (const seed of ids.slice(0, 200)) {
        const d = drawCrab(seed, { size, scrap: true })
        const [paper, ...rest] = d.scraps
        expect(paper!.token).toBe('paper')
        const [vx, vy, vw, vh] = d.viewBox.split(' ').map(Number) as [
          number,
          number,
          number,
          number,
        ]
        for (const s of rest)
          for (const p of s.points) {
            const shown = p[0] >= vx && p[0] <= vx + vw && p[1] >= vy && p[1] <= vy + vh
            if (shown) expect(inside(p, paper!.points)).toBe(true)
          }
      }
    }
  })

  test('is drawn without the scrap unless asked', () => {
    expect(drawCrab('agt_2e2ac0ea', { size: 24 }).scraps[0]!.token).not.toBe('paper')
  })
})

describe('Crab', () => {
  test('draws the same scraps as crab()', () => {
    const html = renderToStaticMarkup(
      createElement(Crab, { seed: 'agt_2e2ac0ea', size: 40, label: 'Agent' }),
    )
    const fromString = crab('agt_2e2ac0ea', { size: 40, label: 'Agent' })
    expect(points(html)).toEqual(points(fromString))
    expect(html).toContain('role="img"')
  })
})
