// A window opened while the model writes shows what it wrote so far, over a real server: the text
// is in the memory of the process that runs the model, and nowhere in what Wica stores.

import { expect, test } from 'bun:test'
import { modelFromPromise } from '@workers-intelligence-commons/harness'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { startSinglePersonWica } from './fixtures/wica.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

test('a window opened in the middle of a thought shows what was already thought, then the rest', async () => {
  const halfway = Promise.withResolvers<void>()
  const goOn = Promise.withResolvers<void>()
  // Longer than one piece of live text.
  const before = 'The receipts are by date. '.repeat(120)
  const wica = await startSinglePersonWica(
    modelFromPromise({
      contextSize: 100_000,
      reasoningLevels: [],
      stream: async function* () {
        yield { type: 'reasoning_delta', text: before }
        halfway.resolve()
        await goOn.promise
        yield { type: 'reasoning_delta', text: 'Then by shop.' }
        yield { type: 'part', part: { type: 'reasoning', text: `${before}Then by shop.` } }
        yield { type: 'text_delta', text: 'Done.' }
        yield { type: 'part', part: { type: 'text', text: 'Done.' } }
      },
    }),
  )
  try {
    const cookie = await wica.launch()
    const open = () =>
      createWicaClient({
        url: wica.url,
        fetch: (request) => {
          request.headers.set('cookie', cookie)
          return fetch(request)
        },
        webSocket: (url) => new WebSocket(url, { headers: { cookie } } as never),
      })
    const first = open()
    const { id } = value(await first.createAgent({ name: 'Sorter' }))
    const early = first.conversationStream(id)
    const stopEarly = early.listen(() => {})
    value(await first.send(id, { parts: [{ type: 'text', text: 'Sort them' }] }))
    await halfway.promise

    const late = open().conversationStream(id)
    const stopLate = late.listen(() => {})
    const thought = (stream: typeof late) => [...stream.live().values()].join('')
    const until = async (text: string) => {
      for (let i = 0; i < 400; i++) {
        if (thought(late) === text && thought(early) === text) return
        await Bun.sleep(5)
      }
      expect({ late: thought(late), early: thought(early) }).toEqual({ late: text, early: text })
    }
    await until(before)
    expect(
      JSON.stringify(value(await wica.runtime.log.snapshot(`conversation:${id}`))),
    ).not.toContain('receipts')
    goOn.resolve()
    await wica.settle()
    for (let i = 0; i < 400 && late.live().size > 0; i++) await Bun.sleep(5)
    expect(late.live().size).toBe(0)
    stopEarly.close()
    stopLate.close()
  } finally {
    goOn.resolve()
    await wica.stop()
  }
}, 15_000)
