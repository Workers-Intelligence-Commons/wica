// Where the small sheets and lists open: on the screen itself, from their button's place, inside
// the window, so that a box that clips around the button, such as the rail, never cuts them; and
// how the keyboard moves between the dock's tabs.

import { plugin } from 'bun'
import { describe, expect, test } from 'bun:test'

plugin({
  name: 'react-native for the web',
  setup(build) {
    const web = Bun.resolveSync('react-native-web', import.meta.dir)
    build.onLoad({ filter: /\/node_modules\/react-native\/index\.js$/u }, () => ({
      contents: `export * from ${JSON.stringify(web)}`,
      loader: 'js',
    }))
  },
})

const { placeOf } = await import('../src/ui/Popover.tsx')
const { listRoom } = await import('../src/composer/MessageComposer.tsx')
const { nextTab } = await import('../src/rooms/Room.tsx')

const window = { width: 1366, height: 800 }
const sheet = { width: 240, height: 200 }

describe('a sheet from a button', () => {
  test("opens to the right of a rail's button, its foot on the button's foot", () => {
    // The person's button at the foot of the rail.
    const at = placeOf('right', { left: 14, top: 740, width: 44, height: 44 }, sheet, window)
    expect(at.left).toBe(66)
    expect(at.top + sheet.height).toBe(784)
  })

  test('stays inside the window when its side has no room', () => {
    expect(placeOf('above', { left: 1300, top: 40, width: 44, height: 44 }, sheet, window)).toEqual(
      {
        left: 1366 - 240 - 8,
        top: 8,
      },
    )
    expect(
      placeOf('below-end', { left: 4, top: 760, width: 44, height: 44 }, sheet, window),
    ).toEqual({
      left: 8,
      top: 800 - 200 - 8,
    })
  })
})

describe('the lists of models', () => {
  test('open toward the larger space, no taller than it', () => {
    expect(listRoom({ top: 120, bottom: 300 }, 900)).toEqual({ placement: 'below', height: 584 })
    expect(listRoom({ top: 700, bottom: 860 }, 900)).toEqual({ placement: 'above', height: 684 })
  })
})

describe("the dock's tabs", () => {
  test('move with the arrows, wrapping, and with Home and End', () => {
    expect(nextTab('ArrowDown', 0, 3)).toBe(1)
    expect(nextTab('ArrowDown', 2, 3)).toBe(0)
    expect(nextTab('ArrowUp', 0, 3)).toBe(2)
    expect(nextTab('Home', 2, 3)).toBe(0)
    expect(nextTab('End', 0, 3)).toBe(2)
    expect(nextTab('a', 0, 3)).toBeNull()
    expect(nextTab('ArrowDown', -1, 3)).toBeNull()
  })
})
