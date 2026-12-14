// The icons of the web build are copies of the design system's brand images of Wica: when those
// change, the kept icons must be copied again with `bun scripts/icons.ts`.

import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { ICONS } from '../scripts/icons.ts'

for (const [name, source] of Object.entries(ICONS)) {
  test(`the web build's ${name} is the design system's current brand image`, () => {
    const kept = readFileSync(new URL(`../public/${name}`, import.meta.url))
    expect(kept.equals(readFileSync(source))).toBe(true)
  })
}
