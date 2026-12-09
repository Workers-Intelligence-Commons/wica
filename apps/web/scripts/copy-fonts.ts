// Puts the design system's fonts where the built stylesheets look for them. The tokens' stylesheet
// names its fonts relative to itself (`../fonts/`), and Metro moves the stylesheet to
// `dist/_expo/static/css/` without carrying the files along.

import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { out } from './out.ts'

const fonts = fileURLToPath(
  new URL(
    '.',
    import.meta.resolve('@workers-intelligence-commons/tokens/fonts/OFL-barriecito.txt'),
  ),
)
const target = out('_expo/static/fonts/')
await cp(fonts, target, { recursive: true })
