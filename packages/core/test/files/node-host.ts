// Run by Node: serves the store its argument describes, on a free port it prints.

import * as fs from 'node:fs/promises'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { folderObjects } from '../../src/files/adapters/folder/store.ts'
import { s3Objects, type S3Options } from '../../src/files/adapters/s3/store.ts'
import { objectHost } from './host.ts'

const asked = JSON.parse(process.argv[2] ?? '') as { folder: string } | S3Options
const answer = objectHost(
  'folder' in asked ? folderObjects({ folder: asked.folder, fs }) : s3Objects(asked),
)

const server = createServer(async (incoming, outgoing) => {
  const { method = 'GET', url = '/', headers } = incoming
  const response = await answer(
    new Request(`http://127.0.0.1${url}`, {
      method,
      headers: headers as Record<string, string>,
      ...(method === 'PUT' ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    } as RequestInit),
  )
  outgoing.writeHead(response.status)
  if (response.body === null) return void outgoing.end()
  Readable.fromWeb(response.body as never)
    .on('error', () => outgoing.destroy())
    .pipe(outgoing)
    .on('close', () => void response.body?.cancel().catch(() => undefined))
})
server.listen(0, '127.0.0.1', () => console.log((server.address() as { port: number }).port))
// The test closes this input when it ends.
process.stdin.resume().on('end', () => process.exit(0))
