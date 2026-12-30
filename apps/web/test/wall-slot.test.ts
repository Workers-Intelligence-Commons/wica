import { describe, expect, test } from 'bun:test'
import { widestGap } from '../src/rooms/wall-slot.tsx'

// Where a toast stands on the wall of a room: over nothing that can be pressed.
describe('the widest gap of a line', () => {
  const line = { left: 0, right: 800 }

  test('is between the way back and the actions', () => {
    expect(
      widestGap(line, [
        { left: 640, right: 800 },
        { left: 0, right: 90 },
      ]),
    ).toEqual({ left: 90, right: 640 })
  })

  test('is on the wider side of a calendar that hangs in the line', () => {
    const [back, actions] = [
      { left: 0, right: 90 },
      { left: 640, right: 800 },
    ]
    expect(widestGap(line, [back, { left: 400, right: 516 }, actions])).toEqual({
      left: 90,
      right: 400,
    })
    expect(widestGap(line, [back, { left: 160, right: 276 }, actions])).toEqual({
      left: 276,
      right: 640,
    })
  })

  test('keeps clear of what overlaps, and has no width on a full line', () => {
    expect(
      widestGap(line, [
        { left: 0, right: 500 },
        { left: 100, right: 200 },
      ]),
    ).toEqual({ left: 500, right: 800 })
    const full = widestGap(line, [{ left: -8, right: 808 }])
    expect(full.right - full.left).toBeLessThanOrEqual(0)
  })
})
