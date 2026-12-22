// A Wicamarade made with a context runs once as it is born, and keeps what it needs of that context
// in its own notes, through its own note tool: nobody else writes in them (ADR 0058). Made without
// one, it does nothing until someone talks to it. On the demonstration's Wica, whose model keeps
// all of the context as the general note, over Wica's API as the interface calls it.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { startDemoWica } from './e2e/wica.ts'

let wica: Awaited<ReturnType<typeof startDemoWica>>
let cookie = ''

beforeAll(async () => {
  wica = await startDemoWica('single-person', 0, { delayMs: 0 })
  const launched = await fetch(wica.launch, { redirect: 'manual' })
  cookie = launched.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
})
afterAll(() => wica?.stop())

const api = async (method: string, path: string, body?: object) => {
  const answer = await fetch(`${wica.url}/api${path}`, {
    method,
    headers: { cookie, origin: wica.url, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: answer.status, body: (await answer.json().catch(() => null)) as never }
}

type Item = { readonly kind: string; readonly tool?: string }
/** The items of the agent's conversation, once its work is over. */
async function settled(agentId: string): Promise<readonly Item[]> {
  let last = ''
  for (let tries = 0; tries < 100; tries++) {
    const { body } = await api('GET', `/conversations/${agentId}/messages`)
    const entries = (body as { items?: Item[] } | null)?.items ?? []
    const now = JSON.stringify(entries)
    if (now === last && entries.at(-1)?.kind !== 'tool_call') return entries
    last = now
    await Bun.sleep(100)
  }
  throw new Error('the conversation never settled')
}

test('a Wicamarade made with a context writes its own general note from it as it is born', async () => {
  const context = 'Ada files her taxes in May. Her receipts are in a shoebox.'
  const made = await api('POST', '/agents', { name: 'Paperwork', context })
  expect(made.status).toBe(201)
  const { id } = made.body as { id: string }
  const items = await settled(id)
  // The note comes from the Wicamarade's own call of its note tool.
  expect(items.filter((i) => i.kind === 'tool_call').map((i) => i.tool)).toEqual(['save_note'])
  const note = await api('GET', `/notes/note?path=${encodeURIComponent(`agent/${id}/general.md`)}`)
  expect((note.body as { text: string }).text).toContain(context)
})

test('a Wicamarade made without a context runs nothing', async () => {
  const made = await api('POST', '/agents', { name: 'Garden' })
  expect(made.status).toBe(201)
  const { id } = made.body as { id: string }
  await Bun.sleep(300)
  expect(await settled(id)).toEqual([])
  const note = await api('GET', `/notes/note?path=${encodeURIComponent(`agent/${id}/general.md`)}`)
  expect(note.status).toBe(404)
})
