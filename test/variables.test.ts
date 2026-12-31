// The environment variables of Wica are one list (ADR 0080): what an administrator can set on the
// screen is never one, and a name that only a build, a demonstration or Docker reads is not a setting of
// Wica. So every name in the sources and in the deployment files is in that list, or here.

import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { VARIABLES } from '../packages/core/src/platform/variables.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

/** What reads each name that no running Wica reads. */
const NOT_OF_WICA: Readonly<Record<string, string>> = {
  WICA_VERSION: 'the build of the Docker images',
  WICA_BASE_PATH: 'the build of the interface',
  WICA_SERVER_URL: 'the build of the interface',
  WICA_WEB_OUT: 'the build of the interface',
  WICA_BUILD_FOR: 'the build of the application',
  WICA_KEYCHAIN: 'the programs of a computer, for a trial',
  WICA_APPLICATION: 'a command of the application, which gives it',
  WICA_DEMO_PUSH: 'the demonstration',
  // Constants of the code.
  WICA_REQUESTS: 'the application',
  WICA_SECTIONS: 'the interface',
  WICA_TITLES: 'the interface',
  WICA_MCP_TOOLS: "Wica's own tools",
}

test('every name of a variable is in the one list, or read by no running Wica', async () => {
  const found = new Map<string, string>()
  const files = new Bun.Glob('{apps,packages,packaging,scripts}/**/*').scan({
    cwd: root,
    dot: true,
  })
  for await (const file of files) {
    if (/(^|\/)(node_modules|dist[^/]*|test|\.expo|\.astro|binaries|pages)\//u.test(file)) continue
    if (!/\.(ts|tsx|mjs|cjs|json|jsonc|yml|yaml|toml|example)$|(Dockerfile|Caddyfile)$/u.test(file))
      continue
    const text = await Bun.file(`${root}${file}`).text()
    for (const [name] of text.matchAll(/\bWICA_[A-Z0-9_]*[A-Z0-9]\b/gu)) found.set(name, file)
  }
  expect(found.size).toBeGreaterThan(Object.keys(VARIABLES).length)
  const unknown = [...found].filter(([name]) => !(name in VARIABLES) && !(name in NOT_OF_WICA))
  expect(unknown).toEqual([])
})
