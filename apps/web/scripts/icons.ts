// Makes the browser's icons of Wica from the design system's Wica mark, into `public/`, which Expo's
// web export copies into the web build: `favicon.svg`, which follows the system's light or dark
// scheme, `favicon-32.png` for browsers without SVG icons, and `apple-touch-icon.png`, on paper,
// for a phone's home screen. The PNGs need `rsvg-convert` (librsvg), so they are made here and
// kept in the repository rather than at each build: run `bun scripts/icons.ts` after the mark
// changes, and a test says when `favicon.svg` no longer matches it.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LOGOS = new URL('../../../vendor/wic-design-system/packages/tokens/logos/', import.meta.url)
const PUBLIC = new URL('../public/', import.meta.url)
/** The design system's paper, in its light scheme. */
const PAPER = '#f2ead9'

/** The shapes of a mark of the design system, without its `<svg>` element. */
const shapesOf = (file: string) => {
  const svg = readFileSync(new URL(file, LOGOS), 'utf8')
  const inner = /<svg[^>]*>([\s\S]*)<\/svg>/u.exec(svg)?.[1]
  if (inner === undefined) throw new Error(`${file} holds no <svg> element`)
  return inner.trim()
}

/**
 * The mark is 164 by 128: centred in a square, so that a browser does not stretch it, with `margin`
 * around it, and on a `background` when one is given.
 */
const square = (content: string, background?: string, margin = 0) => {
  const side = 164 + 2 * margin
  const box = `${-margin} ${-18 - margin} ${side} ${side}`
  const ground = background
    ? `<rect x="${-margin}" y="${-18 - margin}" width="${side}" height="${side}" fill="${background}"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${side}" height="${side}">${ground}${content}</svg>\n`
}

/** The SVG icon: the mark in ink on light pages, and its reverse in a dark scheme. */
export const faviconSvg = () =>
  square(
    `<style>.dark{display:none}@media (prefers-color-scheme:dark){.light{display:none}.dark{display:inline}}</style>` +
      `<g class="light">${shapesOf('wica-mark.svg')}</g><g class="dark">${shapesOf('wica-mark-reverse.svg')}</g>`,
  )

if (import.meta.main) {
  writeFileSync(new URL('favicon.svg', PUBLIC), faviconSvg())
  const png = (svg: string, size: number, name: string) => {
    const made = Bun.spawnSync(
      [
        'rsvg-convert',
        '--width',
        String(size),
        '--height',
        String(size),
        '--output',
        fileURLToPath(new URL(name, PUBLIC)),
      ],
      { stdin: new TextEncoder().encode(svg), stderr: 'inherit' },
    )
    if (made.exitCode !== 0) throw new Error(`rsvg-convert could not make ${name}`)
  }
  png(square(shapesOf('wica-mark.svg')), 32, 'favicon-32.png')
  png(square(shapesOf('wica-mark.svg'), PAPER, 28), 180, 'apple-touch-icon.png')
}
