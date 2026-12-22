// Where a tooltip goes (src/ui/tips.ts): whole inside the window, beside its button and never over
// it. How tooltips show and hide is the design system's, tested there.

import { describe, expect, test } from 'bun:test'
import { tipPlace } from '../src/ui/tips.ts'

const view = { width: 1280, height: 800 }
const button = (left: number, top: number) => ({ left, top, right: left + 44, bottom: top + 44 })

describe('the place of a tooltip', () => {
  test('is the side its button asks for, centred on it, when it has room there', () => {
    const at = button(600, 400)
    const tip = { width: 100, height: 26 }
    expect(tipPlace(at, tip, view, 'down')).toEqual({ left: 572, top: 450 })
    expect(tipPlace(at, tip, view, 'up')).toEqual({ left: 572, top: 368 })
    expect(tipPlace(at, tip, view, 'left')).toEqual({ left: 494, top: 409 })
    expect(tipPlace(at, tip, view, 'right')).toEqual({ left: 650, top: 409 })
  })

  test('is the other side when the window ends too soon', () => {
    const tip = { width: 200, height: 26 }
    expect(tipPlace(button(20, 400), tip, view, 'left').left).toBe(70)
    expect(tipPlace(button(600, 2), tip, view, 'up').top).toBe(52)
  })

  test('is whole in the window and off its button, wherever the button is', () => {
    const tip = { width: 280, height: 62 }
    for (const size of [view, { width: 360, height: 740 }])
      for (let left = 0; left <= size.width - 44; left += 31)
        for (let top = 0; top <= size.height - 44; top += 29)
          for (const side of ['up', 'down'] as const) {
            const at = tipPlace(button(left, top), tip, size, side)
            expect(at.left).toBeGreaterThanOrEqual(0)
            expect(at.left + tip.width).toBeLessThanOrEqual(size.width)
            expect(at.top).toBeGreaterThanOrEqual(0)
            expect(at.top + tip.height).toBeLessThanOrEqual(size.height)
            expect(at.top >= top + 44 || at.top + tip.height <= top).toBe(true)
          }
  })
})
