import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { suiteConformance } from '../../src/protocol/suites/conformance.ts'
import { slhDsaSuite } from '../../src/protocol/suites/node.ts'
import { webSuites } from '../../src/protocol/suites/index.ts'

suiteConformance(webSuites)

// Bun has no SLH-DSA, so the suite must say so instead of signing.
test('the SLH-DSA suite is unavailable on Bun, and says so', async () => {
  const pair = await slhDsaSuite.generate()
  expect(pair.ok ? 'generated' : pair.failure._tag).toBe('SuiteUnavailable')
})

// Node's node:crypto has SLH-DSA: the same promises are checked there.
test('the SLH-DSA suite keeps the promises of Suite on Node', async () => {
  const script = fileURLToPath(new URL('./slh-dsa-on-node.ts', import.meta.url))
  const run = Bun.spawnSync(['node', script], { stderr: 'pipe' })
  expect(run.stderr.toString()).not.toContain('Error')
  expect(JSON.parse(run.stdout.toString())).toEqual([])
}, 60_000)
