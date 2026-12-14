// Puts the browser's icons of Wica into `public/`, which Expo's web export copies into the web build.
// They are the design system's brand images of Wica, kept in the repository: `favicon.svg` follows
// the system's light or dark scheme, `favicon-32.png` is for browsers without SVG icons, and
// `apple-touch-icon.png`, on paper, is for a phone's home screen. Run `bun scripts/icons.ts` after
// the design system's images change, and a test says when the kept copies no longer match them.

import { copyFileSync } from 'node:fs'

const APP_ICONS = new URL(
  '../../../vendor/wic-design-system/packages/brand/exports/app-icon/',
  import.meta.url,
)
const PUBLIC = new URL('../public/', import.meta.url)

/** Each icon of the web build, with the brand image it is a copy of. */
export const ICONS = {
  'favicon.svg': new URL('wica.svg', APP_ICONS),
  'favicon-32.png': new URL('wica-light-32.png', APP_ICONS),
  'apple-touch-icon.png': new URL('wica-light-180.png', APP_ICONS),
} as const

if (import.meta.main) {
  for (const [name, source] of Object.entries(ICONS)) copyFileSync(source, new URL(name, PUBLIC))
}
