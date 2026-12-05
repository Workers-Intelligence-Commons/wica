// Puts the design system's fonts where the built stylesheets look for them. The tokens' stylesheet
// names its fonts relative to itself (`../fonts/`), and Metro moves the stylesheet to
// `dist/_expo/static/css/` without carrying the files along.

import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const fonts = fileURLToPath(
  new URL(
    '.',
    import.meta.resolve('@workers-intelligence-commons/tokens/fonts/OFL-barriecito.txt'),
  ),
)
const target = fileURLToPath(new URL('../dist/_expo/static/fonts/', import.meta.url))
await cp(fonts, target, { recursive: true })
