// The store of files that a test asks for, run by Node, as Wica's server runs it.

import { fileURLToPath } from 'node:url'
import type { S3Options } from '../../src/files/adapters/s3/store.ts'
import { hosted } from './host.ts'

/** The store `asked` describes, run by Node. */
export async function onNode(asked: { folder: string } | S3Options) {
  const child = Bun.spawn(
    ['node', fileURLToPath(new URL('./node-host.ts', import.meta.url)), JSON.stringify(asked)],
    {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'inherit',
    },
  )
  const { value } = await child.stdout.getReader().read()
  const port = Number(new TextDecoder().decode(value))
  if (!(port > 0)) throw new Error('the host on Node did not start')
  return {
    objects: hosted((path, init) => fetch(`http://127.0.0.1:${port}${path}`, init)),
    close: async () => {
      child.kill()
      await child.exited
    },
  }
}
