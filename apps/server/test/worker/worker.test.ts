import { expect, test } from 'bun:test'
import { migrations } from '../../src/worker/migrations.ts'

test('bundles one migration for each entry of the journal', () => {
  const names = migrations.journal.entries.map((e) => `m${String(e.idx).padStart(4, '0')}`)
  expect(Object.keys(migrations.migrations).toSorted()).toEqual(names)
})

const matches = (pattern: string, path: string) =>
  pattern.endsWith('/*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern

test('the CDN serves every page of the interface Wica sends a browser to, never the Worker', async () => {
  const { interfacePages } = await import('../../../../packages/wica-client/src/api/protocol.ts')
  const config = Bun.JSONC.parse(
    await Bun.file(
      new URL('../../../../packaging/cloudflare/wrangler.jsonc', import.meta.url),
    ).text(),
  ) as { assets: { run_worker_first: string[] } }
  const patterns = config.assets.run_worker_first
  // A path goes to the Worker when a pattern names it and no negative pattern takes it back.
  const toWorker = (path: string) =>
    patterns.some((p) => !p.startsWith('!') && matches(p, path)) &&
    !patterns.some((p) => p.startsWith('!') && matches(p.slice(1), path))
  expect(Object.values(interfacePages).filter(toWorker)).toEqual([])
  expect(toWorker('/oauth/token')).toBe(true)
})
