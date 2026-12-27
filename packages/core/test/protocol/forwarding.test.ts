// The flow of a forwarded request between Wica's requester and the machine's responder (ADR
// 0047), over a link that delivers each message after the current task, as a socket would: bodies
// cross whole in any piece sizes, and a body nobody reads holds only its window ahead.

import { expect, test } from 'bun:test'
import {
  type ForwardHandler,
  type ForwardMessage,
  type ForwardOptions,
  ForwardRequester,
  ForwardResponder,
} from '../../src/protocol/forwarding.ts'
import { ok } from '../../src/result.ts'

function link(handler: ForwardHandler, options: ForwardOptions = {}) {
  const sizes = { request: 0, response: 0 }
  const deliver = (to: { receive(m: ForwardMessage): void }, message: ForwardMessage) => {
    if (message.k === 'body') sizes.request += message.chunk.length
    if (message.k === 'chunk') sizes.response += message.chunk.length
    setTimeout(() => to.receive(message), 0)
  }
  const requester: ForwardRequester = new ForwardRequester(
    (message) => deliver(responder, message),
    options,
  )
  const responder: ForwardResponder = new ForwardResponder(
    (message) => deliver(requester, message),
    handler,
    options,
  )
  return { requester, sizes }
}

/** `total` bytes in pieces of `piece` bytes, numbered so that a lost or moved byte shows. */
const pieces = (total: number, piece: number) => {
  let at = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= total) return controller.close()
      const size = Math.min(piece, total - at)
      controller.enqueue(Uint8Array.from({ length: size }, (_, i) => (at + i) % 251))
      at += size
    },
  })
}

const nothing = () => {}

const expected = (total: number) => Uint8Array.from({ length: total }, (_, i) => i % 251)

const bytesOf = async (stream: ReadableStream<Uint8Array>) =>
  new Uint8Array(await new Response(stream).arrayBuffer())

const request = (body: ReadableStream<Uint8Array> | null) => ({
  method: body === null ? 'GET' : 'POST',
  url: 'http://service.test/',
  headers: [],
  redirect: 'follow' as const,
  body,
})

test('a body many windows long, in pieces smaller than a chunk, reaches a machine that reads it whole before answering', async () => {
  const { requester } = link(
    async (forwarded) => {
      const body = await bytesOf(forwarded.body as ReadableStream<Uint8Array>)
      return ok({ status: 200, statusText: 'OK', headers: [], body: new Response(body).body! })
    },
    { window: 4096, maxChunk: 1024 },
  )
  const answer = await requester.forward(request(pieces(50_000, 100)))
  if (!answer.ok) throw new Error(answer.failure._tag)
  expect(await bytesOf(answer.value.body)).toEqual(expected(50_000))
})

test('a response nobody reads crosses only its window, and the rest once it is read', async () => {
  const window = 8192
  const { requester, sizes } = link(
    async () => ok({ status: 200, statusText: 'OK', headers: [], body: pieces(200_000, 3000) }),
    { window, maxChunk: 2048 },
  )
  const answer = await requester.forward(request(null))
  if (!answer.ok) throw new Error(answer.failure._tag)
  await Bun.sleep(50)
  expect(sizes.response).toBeLessThanOrEqual(window)
  expect(await bytesOf(answer.value.body)).toEqual(expected(200_000))
})

test('a request body the machine does not read crosses only its window', async () => {
  const window = 8192
  let release: () => void = nothing
  const { requester, sizes } = link(
    (forwarded) =>
      new Promise((resolve) => {
        release = () =>
          resolve(
            ok({
              status: 200,
              statusText: 'OK',
              headers: [],
              body: forwarded.body as ReadableStream<Uint8Array>,
            }),
          )
      }),
    { window, maxChunk: 2048 },
  )
  const answer = requester.forward(request(pieces(100_000, 5000)))
  await Bun.sleep(50)
  expect(sizes.request).toBeLessThanOrEqual(window)
  release()
  const answered = await answer
  if (!answered.ok) throw new Error(answered.failure._tag)
  expect(await bytesOf(answered.value.body)).toEqual(expected(100_000))
})
