// On a phone's top bar a tooltip stays on the screen. How tooltips hide after Escape or a press is
// the design system's, tested there.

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

const { tipBelow } = await import('../src/shell/Rail.tsx')

describe("a tooltip under a button of the phone's top bar", () => {
  test('starts at the button on the left half of the screen and ends at it on the right half', () => {
    expect(tipBelow({ left: 8, right: 52 }, 390)).toEqual({
      left: '8px',
      right: 'auto',
      room: '374px',
    })
    expect(tipBelow({ left: 338, right: 382 }, 390)).toEqual({
      left: 'auto',
      right: '8px',
      room: '374px',
    })
    // A button in the middle of the bar keeps its tooltip inside the screen on either side.
    expect(tipBelow({ left: 150, right: 194 }, 360).room).toBe('202px')
    expect(tipBelow({ left: 260, right: 304 }, 360).room).toBe('296px')
  })
})
