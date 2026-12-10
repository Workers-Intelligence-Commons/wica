// Puts the design system's fonts where Expo's development server serves them: the tokens'
// stylesheet names its fonts `../fonts/`, which the export fills with `scripts/copy-fonts.ts`, and
// which the page resolves to `/fonts/` while developing. Without them the page falls back to a
// plain serif and the cut lettering of Wica's titles is gone.

import { cp, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const fonts = fileURLToPath(
  new URL(
    '.',
    import.meta.resolve('@workers-intelligence-commons/tokens/fonts/OFL-barriecito.txt'),
  ),
)
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fonts')
await mkdir(target, { recursive: true })
await cp(fonts, target, { recursive: true })
console.log(`The fonts of the design system are in ${target}.`)
