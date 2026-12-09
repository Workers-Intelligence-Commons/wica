// Puts LobeHub's icons of model providers where the composer's model menu loads them, `/logos/`:
// Wica names a provider's logo by its name in the set, so every icon of the set goes along.

import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { out } from './out.ts'

const icons = fileURLToPath(
  new URL('.', import.meta.resolve('@lobehub/icons-static-svg/icons/anthropic.svg')),
)
const target = out('logos/')
await cp(icons, target, { recursive: true })
