// What the person has forgotten in a note comes back where it was, in whatever order they undo it
// (ADR 0111).

import { expect, test } from 'bun:test'
import { forget, type NoteState, partsOf, putBack } from '../src/text/notes.ts'

const LINES = [
  '- a',
  '# T',
  '  - c',
  '- b',
  'words here',
  '',
  '  under',
  '1. one',
  '| x | y |',
  '|---|---|',
  '| 1 | 2 |',
  '    - deep',
  '> q',
  'Name: x',
]
/** The same numbers at each run. */
function numbers(seed: number) {
  let last = seed
  return (below: number) => {
    last = (last * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor(last / 65_536) % below
  }
}
/** The lines with words: the empty ones between them may differ. */
const worded = (text: string) => text.split('\n').filter((line) => line.trim() !== '')

test('everything forgotten comes back in its place, in any order', () => {
  const pick = numbers(1)
  for (let n = 0; n < 20_000; n++) {
    const text = Array.from({ length: 2 + pick(6) }, () => LINES[pick(LINES.length)]!).join('\n')
    let state: NoteState = { text, forgotten: [] }
    for (let i = 0; i < 3; i++) {
      const parts = partsOf(state.text)
      if (parts.length > 0) state = forget(state, parts[pick(parts.length)]!, `f${i}`)
    }
    while (state.forgotten.length > 0) {
      // Only what is not inside another forgotten part has its "Undo" on the page.
      const shown = state.forgotten.filter(({ inside }) => inside === null)
      state = putBack(state, shown[pick(shown.length)]!.id)
    }
    expect(worded(state.text)).toEqual(worded(text))
  }
})
