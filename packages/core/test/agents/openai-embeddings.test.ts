// Embeddings over an OpenAI-compatible endpoint. What every adapter of the port does is in its
// conformance suite; this is the request of the API.

import { expect, test } from 'bun:test'
import { openAiEmbeddings } from '../../src/agents/adapters/openai-embeddings/embeddings.ts'

test('give one vector per text, in the order of the texts', async () => {
  const asked: unknown[] = []
  const embeddings = openAiEmbeddings({
    baseUrl: 'https://e.example/v1/',
    model: 'small',
    apiKey: 'key',
    fetch: (async (url: string, init: RequestInit) => {
      asked.push([
        url,
        new Headers(init.headers).get('authorization'),
        JSON.parse(String(init.body)),
      ])
      return Response.json({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
        usage: { prompt_tokens: 7, total_tokens: 7 },
      })
    }) as unknown as typeof fetch,
  })
  expect(await embeddings.embed(['a', 'b'])).toEqual({
    ok: true,
    value: {
      vectors: [
        [1, 0],
        [0, 1],
      ],
      tokens: 7,
    },
  })
  expect(asked).toEqual([
    ['https://e.example/v1/embeddings', 'Bearer key', { model: 'small', input: ['a', 'b'] }],
  ])
})
