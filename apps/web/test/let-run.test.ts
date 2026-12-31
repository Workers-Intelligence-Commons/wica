// A page the person let run stays let run (ADR 0059): coming back to the room, or opening Wica
// again, does not ask once more.

import { describe, expect, test } from 'bun:test'
import { hasLetRun, type Kept, letRun, MOST_KEPT } from '../src/pages/let-run.ts'

/** A browser's storage that keeps what it is given, as a person's browser does between visits. */
const storage = (): Kept & { readonly entries: Map<string, string> } => {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
  }
}

describe('a page the person let run', () => {
  test('is still let run in the next visit, and no other page is', () => {
    const browser = storage()
    expect(hasLetRun(browser, 'c1/call-1')).toBe(false)
    letRun(browser, 'c1/call-1')
    // The next visit reads the same storage with nothing else in memory.
    expect(hasLetRun(browser, 'c1/call-1')).toBe(true)
    expect(hasLetRun(browser, 'c1/call-2')).toBe(false)
    expect(hasLetRun(browser, 'c2/call-1')).toBe(false)
  })

  test('keeps the most recent choices when there are too many, and one choice once', () => {
    const browser = storage()
    for (let n = 0; n < MOST_KEPT + 5; n++) letRun(browser, `c/${n}`)
    letRun(browser, `c/${MOST_KEPT + 4}`)
    expect(hasLetRun(browser, 'c/0')).toBe(false)
    expect(hasLetRun(browser, `c/${MOST_KEPT + 4}`)).toBe(true)
    expect(JSON.parse([...browser.entries.values()][0]!)).toHaveLength(MOST_KEPT)
  })

  test('asks again, without a failure, where the browser keeps nothing or holds something else', () => {
    expect(hasLetRun(null, 'c1/call-1')).toBe(false)
    expect(() => letRun(null, 'c1/call-1')).not.toThrow()
    const odd = storage()
    odd.setItem('wica:pages-let-run', '{"not":"a list"}')
    expect(hasLetRun(odd, 'c1/call-1')).toBe(false)
    letRun(odd, 'c1/call-1')
    expect(hasLetRun(odd, 'c1/call-1')).toBe(true)
    const refusing: Kept = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full')
      },
    }
    expect(() => letRun(refusing, 'c1/call-1')).not.toThrow()
  })
})
