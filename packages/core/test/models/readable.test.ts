// What a model receives of the files of a conversation, by what its provider takes (ADR 0101).

import { expect, test } from 'bun:test'
import {
  ModelFailed,
  type ModelPort,
  type ModelRequest,
} from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import { readable } from '../../src/models/readable.ts'

const file = (mediaType: string) => ({
  type: 'file' as const,
  uri: `data:${mediaType};base64,QUJD`,
  mediaType,
  sha256: 'x',
})
const asks = (...types: string[]) =>
  ({
    view: [{ kind: 'message', parts: [{ type: 'text', text: 'Look.' }, ...types.map(file)] }],
  }) as unknown as ModelRequest

/** A model that refuses with `status` any request that holds a file, when it is given one. */
function model(status?: number, after = 0) {
  const seen: string[] = []
  const port = {
    stream: (request: ModelRequest) => {
      const text = JSON.stringify(request)
      seen.push(text)
      const refusal = Stream.fail(
        new ModelFailed({ message: 'no', retryable: false, ...(status ? { status } : {}) }),
      )
      if (status === undefined || !text.includes('data:')) return Stream.make('answer')
      return after === 0 ? refusal : Stream.concat(Stream.make('answer'), refusal)
    },
  } as unknown as ModelPort
  return { port, seen }
}
const run = (port: ModelPort, request: ModelRequest) =>
  Effect.runPromiseExit(Stream.runCollect(port.stream(request)))

const held = async (api: Parameters<typeof readable>[1], type: string) => {
  const { port, seen } = model()
  await run(readable(port, api), asks(type))
  return seen[0]!.includes('data:') ? 'bytes' : seen[0]!.includes(type) ? 'told' : 'silent'
}

test('each provider gets the kinds it takes, and words for the others', async () => {
  expect(await held('responses', 'image/png')).toBe('bytes')
  expect(await held('responses', 'application/pdf')).toBe('told')
  expect(await held('anthropic-messages', 'application/pdf')).toBe('bytes')
  expect(await held('gemini', 'audio/mpeg')).toBe('bytes')
  expect(await held('anthropic-messages', 'application/zip')).toBe('told')
})

test('a model that reads no image still answers, and the request goes twice at most', async () => {
  const { port, seen } = model(400)
  const answered = await run(readable(port, 'responses'), asks('image/png'))
  expect(answered._tag).toBe('Success')
  expect(seen).toHaveLength(2)
  expect(seen[1]).toContain('cannot open')
})

test('a refusal that is not about the file is told as it is', async () => {
  for (const status of [401, 402, 429, 500]) {
    const { port, seen } = model(status)
    expect((await run(readable(port, 'responses'), asks('image/png')))._tag).toBe('Failure')
    expect(seen).toHaveLength(1)
  }
  // Nor is a request without a file ever sent again, nor an answer already begun.
  const plain = model(400)
  await run(readable(plain.port, 'responses'), asks())
  expect(plain.seen).toHaveLength(1)
  const begun = model(400, 1)
  expect((await run(readable(begun.port, 'responses'), asks('image/png')))._tag).toBe('Failure')
  expect(begun.seen).toHaveLength(1)
})
