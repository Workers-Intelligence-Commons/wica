// A server whose store of files does not answer says so at once, instead of starting (ADR 0072).

import { expect, test } from 'bun:test'
import { openObjects } from '../../src/node/objects.ts'

const place = (port: number) =>
  ({
    kind: 's3',
    endpoint: `http://127.0.0.1:${port}`,
    bucket: 'wica-files',
    region: 'auto',
    accessKeyId: 'id',
    secretAccessKey: 'a-secret',
  }) as const

test('a silent store stops the start after a short time, and is named', async () => {
  const mute = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => undefined } })
  const start = performance.now()
  const said = await openObjects(place(mute.port), 200).then(
    () => 'it started',
    (cause: unknown) => String(cause),
  )
  expect(said).toContain('the bucket wica-files at WICA_S3_ENDPOINT')
  expect(said).toContain('did not answer for 0.2 seconds')
  expect(said).not.toContain('a-secret')
  expect(performance.now() - start).toBeLessThan(1000)
  mute.stop(true)
})
