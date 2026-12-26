// Each store of files on the runtime Wica runs it on (ADR 0072): a folder on Bun, as a local Wica,
// and on Node, as a server; S3 on Node, and on Bun too; R2 in workerd.

import { expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Miniflare } from 'miniflare'
import { zipped } from '../../src/account/zip.ts'
import { folderObjects } from '../../src/files/adapters/folder/store.ts'
import { s3Objects, type S3Options } from '../../src/files/adapters/s3/store.ts'
import {
  fileStoreConformance,
  objectStoreConformance,
  type OpenObjects,
} from '../../src/files/conformance.ts'
import { checkObjects } from '../../src/files/files.ts'
import { stopWithRun } from '../miniflare.ts'
import { databases } from '../storage.ts'
import { hosted } from './host.ts'
import { s3Server } from './s3-server.ts'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** The store `asked` describes, run by Node. */
async function onNode(asked: { folder: string } | S3Options) {
  const child = Bun.spawn(['node', here('./node-host.ts'), JSON.stringify(asked)], {
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
  })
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

const inFolder =
  (open: (folder: string) => Promise<Awaited<ReturnType<OpenObjects>>>): OpenObjects =>
  async () => {
    const folder = await fs.mkdtemp(join(tmpdir(), 'wica-files-'))
    const { objects, close } = await open(folder)
    return {
      objects,
      close: async () => {
        await close()
        await fs.rm(folder, { recursive: true, force: true })
      },
    }
  }

const onS3 =
  (open: (settings: S3Options) => Promise<Awaited<ReturnType<OpenObjects>>>): OpenObjects =>
  async () => {
    const server = s3Server()
    const { objects, close } = await open(server.settings)
    return {
      objects,
      close: async () => {
        await close()
        await server.close()
      },
    }
  }

const nothing = async () => undefined

let worker: Promise<Miniflare> | undefined
async function startWorker() {
  const built = await Bun.build({ entrypoints: [here('./worker-host.ts')], target: 'browser' })
  const [output] = built.outputs
  if (!output) throw new AggregateError(built.logs, 'the Worker did not build')
  return stopWithRun(
    new Miniflare({
      workers: [
        {
          config: {
            name: 'files',
            compatibilityDate: '2026-01-01',
            manifest: {
              mainModule: 'files.js',
              modules: { 'files.js': { type: 'esm', contents: await output.text() } },
            },
            env: { FILES: { type: 'r2', name: 'files' } },
          },
        },
      ],
    }),
  )
}

objectStoreConformance({
  'a folder on Bun': inFolder(async (folder) => ({
    objects: folderObjects({ folder, fs }),
    close: nothing,
  })),
  'a folder on Node': inFolder((folder) => onNode({ folder })),
  'S3 on Bun': onS3(async (settings) => ({ objects: s3Objects(settings), close: nothing })),
  'S3 on Node': onS3(onNode),
  'R2 in workerd': async () => {
    const url = await (await (worker ??= startWorker())).ready
    return {
      objects: hosted((path, init) => fetch(new URL(path, url), init)),
      close: nothing,
    }
  },
})

fileStoreConformance(databases)

test('a folder keeps nothing of a file that stopped half-way once it is removed', async () => {
  const folder = await fs.mkdtemp(join(tmpdir(), 'wica-files-'))
  const objects = folderObjects({ folder, fs })
  // What a computer that stopped at once leaves.
  await fs.mkdir(join(folder, 'k1'))
  await fs.writeFile(join(folder, 'k1', 'x.part'), 'half')
  expect(await objects.get('k1')).toEqual({ ok: true, value: null })
  await objects.remove('k1')
  expect(await fs.readdir(folder)).toEqual([])
  // A key never names another place.
  for (const key of ['../k', 'a/b', '..', '']) expect((await objects.get(key)).ok).toBe(false)
  await fs.rm(folder, { recursive: true })
})

test('no file of a folder stays open when nobody reads it, even in an export cut anywhere', async () => {
  const folder = await fs.mkdtemp(join(tmpdir(), 'wica-files-'))
  let open = 0
  const counting = {
    ...fs,
    open: async (...asked: Parameters<typeof fs.open>) => {
      const file = await fs.open(...asked)
      open++
      const close = file.close.bind(file)
      file.close = async () => {
        open--
        await close()
      }
      return file
    },
  }
  const objects = folderObjects({ folder, fs: counting as never })
  for (const key of ['a', 'b']) await objects.put(key, new Blob(['hello']).stream(), 5)
  const got = async (key: string) => {
    const found = await objects.get(key)
    if (!found.ok || found.value === null) throw new Error('no object')
    return found.value
  }
  await got('a')
  expect(open).toBe(0)
  async function* entries() {
    for (const key of ['a', 'b']) yield { name: key, body: await got(key) }
  }
  for (let pieces = 0; pieces < 14; pieces++) {
    const reader = zipped(entries()).getReader()
    for (let read = 0; read < pieces; read++) await reader.read()
    await reader.cancel()
    expect([pieces, open]).toEqual([pieces, 0])
  }
  await fs.rm(folder, { recursive: true })
})

test('an export cut anywhere lets go of the file it was at, whose store may hold a connection', async () => {
  for (let pieces = 1; pieces < 5; pieces++) {
    let held = 0
    async function* entries() {
      for (const name of ['a', 'b']) {
        held++
        const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
          start: (controller) => controller.enqueue(new Uint8Array(1)),
          cancel: () => void held--,
        })
        yield { name, body }
      }
    }
    const reader = zipped(entries()).getReader()
    for (let read = 0; read < pieces; read++) await reader.read()
    await reader.cancel()
    expect([pieces, held]).toEqual([pieces, 0])
  }
})

test('a store that refuses Wica says why at the start, and shows no key', async () => {
  const server = s3Server()
  const why = async (change: Partial<S3Options>) => {
    const checked = await checkObjects(s3Objects({ ...server.settings, ...change }))
    return checked.ok ? 'it works' : String(checked.failure.cause)
  }
  expect(await why({})).toBe('it works')
  expect(server.objects.size).toBe(0)
  const wrong = await why({ secretAccessKey: 'not-the-key' })
  expect(wrong).toContain('403 (SignatureDoesNotMatch)')
  expect(wrong).not.toContain('not-the-key')
  expect(await why({ region: 'elsewhere' })).toContain('AuthorizationHeaderMalformed')
  // A bucket that is not there is no missing file.
  const elsewhere = s3Objects({ ...server.settings, bucket: 'nowhere' })
  expect((await elsewhere.get('k')).ok).toBe(false)
  await server.close()
  expect(await why({})).not.toBe('it works')
})

test('the name of the bucket goes in the host where the address says so', async () => {
  const server = s3Server()
  const { port } = new URL(server.settings.endpoint)
  // `wica-files` is the path of this server; the host carries the same name in a real one.
  const objects = s3Objects({
    ...server.settings,
    endpoint: `http://127.0.0.1:${port}/{bucket}`,
  })
  expect((await checkObjects(objects)).ok).toBe(true)
  await server.close()
})
