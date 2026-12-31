// Builds the interface for the web: Expo's export, then what it does not do itself. The build goes
// to `dist/`, or to the folder `WICA_WEB_OUT` names, for the base path `WICA_BASE_PATH` names
// (ADR 0041), the root when unset, and the page names the server's address `WICA_SERVER_URL` gives
// (ADR 0042), its own origin when unset, which its Content-Security-Policy then allows.

import { fileURLToPath } from 'node:url'

const web = fileURLToPath(new URL('..', import.meta.url))
const steps = [
  [
    'bun',
    'x',
    'expo',
    'export',
    '--platform',
    'web',
    '--output-dir',
    process.env['WICA_WEB_OUT'] ?? 'dist',
  ],
  ['bun', 'scripts/base-path.ts'],
  ['bun', 'scripts/server-address.ts'],
  ['bun', 'scripts/headers.ts'],
  ['bun', 'scripts/copy-fonts.ts'],
  ['bun', 'scripts/copy-logos.ts'],
  ['bun', 'scripts/worker.ts'],
]
for (const step of steps) {
  const done = Bun.spawnSync(step, { cwd: web, stdout: 'inherit', stderr: 'inherit' })
  if (done.exitCode !== 0) process.exit(done.exitCode ?? 1)
}
