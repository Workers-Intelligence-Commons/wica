import { expect, test } from 'bun:test'
import { partsOf, spokenOf } from '../../src/voice/spoken.ts'

test('an answer is said without its marks', () => {
  expect(
    spokenOf(
      '# Beans\n\nWater **them** *twice*, see [the guide](https://a.test/b?c=1).\n\n- [ ] snake_case_name stays\n- 3 * 4 * 5\n\n```ts\nconst a = 1\n```\n\n| Plot | Day |\n| --- | --- |\n| 3 | Monday |',
    ),
  ).toBe(
    'Beans\nWater them twice, see the guide.\nsnake_case_name stays\n3 * 4 * 5\nA piece of code.\nPlot, Day.\n3, Monday.',
  )
})

test('a long text is said whole, in parts that each fit in a call', () => {
  const text = Array.from({ length: 300 }, (_, i) => `This is sentence ${i}.`).join(' ')
  for (const long of [text, 'x'.repeat(5000), `${'a '.repeat(900)}. b`]) {
    const parts = partsOf(long, 700)
    expect(Math.max(...parts.map(({ length }) => length))).toBeLessThanOrEqual(700)
    expect(parts.join('').replaceAll(/\s/gu, '')).toBe(long.replaceAll(/\s/gu, ''))
  }
  expect(partsOf(text, 700).every((part) => part.endsWith('.'))).toBe(true)
  expect(partsOf('', 700)).toEqual([])
})
