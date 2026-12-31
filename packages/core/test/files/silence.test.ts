import { knowing } from '../../src/known-rows.ts'
// A store that goes silent holds nobody for long: a file waits for it only as long as it advances.

import { expect, test } from 'bun:test'
import { s3Objects } from '../../src/files/adapters/s3/store.ts'
import { checkObjects, createFiles } from '../../src/files/files.ts'
import type { ObjectStore } from '../../src/files/port.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { onePlace } from '../fixtures/memory-files.ts'
import { peopled } from '../storage.ts'
import { onNode } from './on-node.ts'
import { s3Server } from './s3-server.ts'

const ANSWER_MS = 300
const KEYS = { bucket: 'b', region: 'r', accessKeyId: 'i', secretAccessKey: 's' }

/** A service that accepts connections and answers each request with `answer`, then says nothing. */
function mute(answer = '') {
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (socket) => void (answer !== '' && socket.write(answer)),
      // Without an answer it does not read on either, so that a sending stops advancing.
      open: (socket) => void (answer === '' && socket.pause()),
    },
  })
  return {
    settings: { ...KEYS, endpoint: `http://127.0.0.1:${server.port}`, answerMs: ANSWER_MS },
    close: () => server.stop(true),
  }
}

/** A body of `chunks` pieces, each `everyMs` after the one before. */
function body(chunks: number, bytes: number, everyMs: number) {
  let left = chunks
  return new ReadableStream<Uint8Array<ArrayBuffer>>(
    {
      async pull(controller) {
        if (left-- === 0) return controller.close()
        await Bun.sleep(everyMs)
        controller.enqueue(new Uint8Array(bytes))
      },
    },
    { highWaterMark: 0 },
  )
}

async function timed<T>(work: T) {
  const start = performance.now()
  const result = await work
  return { result, ms: performance.now() - start }
}

type Settings = Parameters<typeof s3Objects>[0]
const runtimes: Record<
  string,
  (settings: Settings) => Promise<{ objects: ObjectStore; close: () => Promise<void> }>
> = {
  Bun: async (settings) => ({ objects: s3Objects(settings), close: async () => undefined }),
  Node: onNode,
}

for (const [name, open] of Object.entries(runtimes)) {
  test(`on ${name}, a service that never answers fails each request after its short limit`, async () => {
    const service = mute()
    const { objects, close } = await open(service.settings)
    for (const ask of [
      () => objects.put('k', body(1, 10, 0), 10),
      () => objects.put('k', body(400, 100_000, 0), 40_000_000),
      () => objects.get('k'),
      () => objects.remove('k'),
    ]) {
      const { result, ms } = await timed(ask())
      expect(result.ok ? null : String(result.failure.cause)).toContain('did not answer')
      expect(ms).toBeLessThan(ANSWER_MS * 5)
    }
    await close()
    service.close()
  }, 10_000)

  test(`on ${name}, a file that keeps advancing may take longer than the limit`, async () => {
    const service = s3Server()
    const { objects, close } = await open({ ...service.settings, answerMs: ANSWER_MS })
    // The pauses are the sender's, whom the service waits for.
    for (const [chunks, everyMs] of [
      [8, 100],
      [2, 500],
    ] as const) {
      const { result, ms } = await timed(
        objects.put('k', body(chunks, 1000, everyMs), chunks * 1000),
      )
      expect(result.ok).toBe(true)
      expect(ms).toBeGreaterThan(ANSWER_MS * 2)
    }
    await close()
    await service.close()
  }, 10_000)

  test(`on ${name}, a file whose reading stops half-way fails its reader`, async () => {
    const service = mute('HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\nhalf')
    const { objects, close } = await open(service.settings)
    const found = await objects.get('k')
    if (!found.ok || found.value === null) throw new Error('no answer')
    const read = new Response(found.value).arrayBuffer().then(
      () => 'whole',
      () => 'broken',
    )
    const { result, ms } = await timed(read)
    expect(result).toBe('broken')
    expect(ms).toBeLessThan(ANSWER_MS * 5)
    await close()
    service.close()
  }, 10_000)
}

test('keeping a file, checking the store and erasing many files wait for one silence', async () => {
  const service = mute()
  const { db, close } = await peopled.sqlite()
  await knowing(db, { rooms: { garden: 'ada' } })
  const records = sqlitePorts(db).files
  const objects = s3Objects(service.settings)
  const files = createFiles({
    places: onePlace(objects),
    records,
    now: () => new Date(),
    maxBytes: () => 1000,
  })
  const about = {
    person: 'ada',
    conversationId: 'garden',
    origin: 'call',
    name: 'a.txt',
    mediaType: 'text/plain',
    size: 5,
  } as const
  const added = await timed(files.add(about, new Blob(['hello']).stream()))
  expect(added.result.ok).toBe(false)
  expect(added.ms).toBeLessThan(ANSWER_MS * 1.8)
  const checked = await timed(checkObjects(objects))
  expect(checked.result.ok).toBe(false)
  expect(checked.ms).toBeLessThan(ANSWER_MS * 1.8)
  for (const id of ['a', 'b', 'c', 'd'])
    await records.insert({
      ...about,
      id,
      state: 'kept',
      createdAt: new Date(),
      place: 'here',
      copy: null,
    })
  const erased = await timed(files.forget(['garden']))
  expect(erased.result.ok).toBe(false)
  expect(erased.ms).toBeLessThan(ANSWER_MS * 1.8)
  // Asked again once the store answers, the erasure finishes.
  const back = s3Server()
  const again = createFiles({
    places: onePlace(s3Objects(back.settings)),
    records,
    now: () => new Date(),
    maxBytes: () => 1000,
  })
  expect((await again.forget(['garden'])).ok).toBe(true)
  const left = await records.of(['garden'])
  expect(left.ok && left.value.filter(({ state }) => state === 'kept')).toEqual([])
  await back.close()
  service.close()
  await close()
})
