// The icons of the web build come from the design system's Wica mark: when the mark changes, the
// kept icons must be made again with `bun scripts/icons.ts`.

import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { faviconSvg } from '../scripts/icons.ts'

test("the web build's SVG icon is the design system's current Wica mark", () => {
  const kept = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8')
  expect(kept).toBe(faviconSvg())
})
