// Tooltips that do not stay over the screen: Escape or a press hushes the one keyboard focus shows,
// the next key that moves the focus brings them back, and on a phone's top bar a tooltip stays on
// the screen.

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

const { hushAfterKey, hushTips, HUSHED } = await import('../src/ui/tips.ts')
const { tipBelow } = await import('../src/shell/Rail.tsx')

describe('the tooltips that focus shows', () => {
  test('Escape hushes them, a key that moves the focus wakes them, typing leaves them', () => {
    expect(hushAfterKey('Escape')).toBe(true)
    expect(hushAfterKey('Tab')).toBe(false)
    expect(hushAfterKey('ArrowDown')).toBe(false)
    expect(hushAfterKey('a')).toBeNull()
    expect(hushAfterKey('Enter')).toBeNull()
  })

  test('a press hushes them on the whole page, and Tab brings them back', () => {
    const listeners = new Map<string, (event: unknown) => void>()
    const names = new Set<string>()
    const page = {
      documentElement: {
        classList: {
          add: (name: string) => names.add(name),
          toggle: (name: string, on: boolean) => (on ? names.add(name) : names.delete(name)),
        },
      },
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    } as unknown as Document
    const stop = hushTips(page)
    listeners.get('click')?.({})
    expect(names.has(HUSHED)).toBe(true)
    listeners.get('keydown')?.({ key: 'Tab' })
    expect(names.has(HUSHED)).toBe(false)
    listeners.get('keydown')?.({ key: 'Escape' })
    expect(names.has(HUSHED)).toBe(true)
    stop()
    expect(listeners.size).toBe(0)
  })
})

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
