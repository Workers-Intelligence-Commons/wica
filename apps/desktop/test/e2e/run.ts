// The application tried whole, on a screen nobody sees: `bun run e2e:desktop [scenario…]`. It needs
// Linux with `kwin_wayland`, `dbus-daemon` and the Python of the system with GTK 3. What each page
// showed stays in the folder it names.

import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Scenario } from './check.ts'
import { here } from './here.ts'
import { computer } from './computer.ts'
import { editor } from './editor.ts'
import { elsewhere } from './elsewhere.ts'
import { hostile } from './hostile.ts'
import { openScreen } from './screen.ts'

const SCENARIOS: Readonly<Record<string, Scenario>> = { here, elsewhere, hostile, computer, editor }

const folder =
  process.env['WICA_E2E_FOLDER'] ?? join(homedir(), '.cache', 'wica-build', 'e2e-desktop')
const asked = process.argv.slice(2)
const unknown = asked.filter((it) => !Object.hasOwn(SCENARIOS, it))
if (unknown.length > 0) {
  console.error(`There is no ${unknown.join(', ')} among ${Object.keys(SCENARIOS).join(', ')}.`)
  process.exit(2)
}
let failed = 0
for (const [name, scenario] of Object.entries(SCENARIOS)) {
  if (asked.length > 0 && !asked.includes(name)) continue
  const own = join(folder, name)
  const screen = await openScreen(own, { x11: true })
  const pictures = join(folder, 'pictures')
  mkdirSync(pictures, { recursive: true })
  let at = 'start'
  try {
    await scenario({
      screen,
      async step(what, does) {
        at = what
        const began = performance.now()
        await does()
        console.log(`ok   ${name}: ${what} (${((performance.now() - began) / 1000).toFixed(1)} s)`)
      },
      picture: async (page, it) => {
        await page.screenshot({ path: join(pictures, `${name}-${it}.png`) })
      },
    })
  } catch (error) {
    failed += 1
    console.error(`FAIL ${name}: ${at}\n${error instanceof Error ? error.stack : String(error)}`)
  } finally {
    await screen.close()
  }
}
console.log(`What the pages showed is in ${join(folder, 'pictures')}`)
process.exit(failed === 0 ? 0 : 1)
