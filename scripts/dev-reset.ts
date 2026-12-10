// Erases everything `bun run dev` kept on this computer: its database, its settings and its keys,
// so that the next `bun run dev` starts from a Wica nobody has used.

import { rmSync } from 'node:fs'
import { join } from 'node:path'

const dev = join(import.meta.dir, '..', '.dev')
rmSync(dev, { recursive: true, force: true })
console.log(`Erased ${dev}. The next bun run dev starts from a new Wica.`)
