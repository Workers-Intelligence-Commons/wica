// A file sent again after its answer was lost goes under the name it had, from the field of a message
// and from the wall of a room, so that Wica keeps it once. Wica is played: that it keeps such a file
// once is tested on the real one.

import { beforeEach, expect, test } from 'bun:test'
import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { give } from '../src/composer/attached.ts'
import { hangImage } from '../src/rooms/hang.ts'

const LOST = { ok: false, failure: { _tag: 'NetworkFailed' } }
/** The files Wica keeps, by the name each came under. */
let kept: Map<string, string>
let isLost: boolean
const client = {
  async addFile(room: string, _name: string, _file: Blob, upload: string = crypto.randomUUID()) {
    const key = `${room} ${upload}`
    kept.set(key, kept.get(key) ?? `file-${kept.size}`)
    return isLost ? LOST : { ok: true, value: { id: kept.get(key), mediaType: 'image/png' } }
  },
  hangPicture: async () => ({ ok: true, value: {} }),
  removeFile: async () => ({ ok: true, value: undefined }),
} as unknown as WicaClient
const image = (name = 'cat.png') =>
  new File(['a cat'], name, { type: 'image/png', lastModified: 1 })

beforeEach(() => {
  kept = new Map()
  isLost = true
})

test('a file of a message', async () => {
  const files = [{ id: 'one', file: image(), picture: null }]
  expect((await give(client, 'room', files)).ok).toBe(false)
  isLost = false
  expect((await give(client, 'room', files)).ok).toBe(true)
  expect(kept.size).toBe(1)
})

test('an image of a wall chosen again, and not another image or another room', async () => {
  expect((await hangImage(client, 'room', image())).ok).toBe(false)
  isLost = false
  expect((await hangImage(client, 'room', image())).ok).toBe(true)
  expect(kept.size).toBe(1)
  // It hangs: chosen once more, it is another file, since a wall takes down its own.
  await hangImage(client, 'room', image())
  expect(kept.size).toBe(2)
  isLost = true
  await hangImage(client, 'room', image())
  await hangImage(client, 'room', image('dog.png'))
  await hangImage(client, 'other', image('dog.png'))
  expect(kept.size).toBe(5)
})
