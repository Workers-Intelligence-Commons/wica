import { expect, test } from 'bun:test'
import manifest from '../package.json'

test('the package name resolves to its entry', async () => {
  const entry = await import('@workers-intelligence-commons/wica-hub-client')
  expect(entry.packageName).toBe(manifest.name)
})
