// Check of the production licenses of each package against the `allowed` list below.
// license-checker does not follow the workspaces from the root: it runs per package.
// `license-clarifications.json` gives the license of a package that does not declare it, checked
// by the hash of its license file.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const allowed = [
  'MIT',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'ISC',
  'Unlicense',
  'Apache-2.0',
  'MPL-2.0',
  'CC0-1.0',
  'CC-BY-4.0',
  'Python-2.0',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'GPL-3.0-or-later',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'OFL-1.1',
  'BlueOak-1.0.0',
  'LicenseRef-WIC-Logos',
]
const bin = join('node_modules', '.bin', 'license-checker-rseidelsohn')
let failed = false
for (const family of ['packages', 'apps', 'packaging']) {
  if (!existsSync(family)) continue
  for (const name of readdirSync(family)) {
    const dir = join(family, name)
    const manifest = join(dir, 'package.json')
    if (!existsSync(manifest)) continue
    const deps = Object.values(JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {})
    if (deps.every((version) => version.startsWith('workspace:'))) continue
    const done = spawnSync(
      bin,
      [
        '--start',
        dir,
        '--production',
        '--excludePrivatePackages',
        '--clarificationsFile',
        join('scripts', 'license-clarifications.json'),
        '--onlyAllow',
        allowed.join(';'),
      ],
      { encoding: 'utf8' },
    )
    // The tool answers "No packages found in this path" and still exits 0 when the tree it reads is
    // broken, such as a `node_modules` nested in another: a check that examined nothing fails.
    const empty = done.stderr.includes('No packages found')
    if (done.status === 0 && !empty) {
      console.log(`licenses compliant: ${dir}`)
      continue
    }
    if (done.stderr !== '') process.stderr.write(done.stderr)
    console.error(
      empty ? `licenses unchecked in ${dir}: no package was examined` : `license refused in ${dir}`,
    )
    failed = true
  }
}
process.exit(failed ? 1 : 0)
