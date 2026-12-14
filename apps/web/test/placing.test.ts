// Where the composer's lists of models open, and how the keyboard moves between the dock's tabs.
// Where a small sheet opens from its button is the design system's Popover, tested there.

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

const { listRoom } = await import('../src/composer/MessageComposer.tsx')
const { nextTab } = await import('../src/rooms/Room.tsx')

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
