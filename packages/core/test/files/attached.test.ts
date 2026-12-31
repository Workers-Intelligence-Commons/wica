// A file a person adds to a message (ADR 0101), over each way Wica is deployed: its words reach the
// model of its own conversation, and nothing of it reaches someone who may not read it.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { fileUri } from '@workers-intelligence-commons/wica-client/api'
import { spendingWorlds, type SpendingWorld } from '../fixtures/spending-world.ts'

setDefaultTimeout(60_000)

const SECRET = 'The key is under the third pot.'
let t: SpendingWorld
afterEach(() => t.close())

const ok = async <A>(person: string, method: string, path: string, body?: unknown) => {
  const answer = await t.as(person, method, path, body)
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`)
  return answer.body as A
}
const adds = (person: string, room: string, words = SECRET) =>
  t.sends(person, `/api/conversations/${room}/files?name=pots.txt`, new TextEncoder().encode(words))
const added = async (person: string, room: string, words?: string): Promise<string> => {
  const { status, text } = await adds(person, room, words)
  if (status !== 201) throw new Error(text)
  return (JSON.parse(text) as { id: string }).id
}
const says = async (person: string, room: string, file: string) => {
  const answer = await t.as(person, 'POST', `/api/conversations/${room}/messages`, {
    parts: [
      { type: 'file', uri: fileUri(file), mediaType: 'text/plain', sha256: 'x' },
      { type: 'text', text: 'Where is it?' },
    ],
  })
  await t.settle()
  return answer.status
}
const told = () => JSON.stringify(t.net.calls.map(({ body }) => body))
const link = (level: string) =>
  ok<{ id: string; token: string }>('ada', 'POST', `/api/access/agent/${t.agent}/links`, { level })

async function start(world: (typeof spendingWorlds)[keyof typeof spendingWorlds]) {
  t = await world({})
  for (const person of ['ada', 'bob'])
    await ok(person, 'PUT', '/api/models/access/person/openai/key', { key: `sk-of-${person}` })
}

for (const [name, world] of Object.entries(spendingWorlds))
  describe(name, () => {
    test('its words reach the model with its name and its identifier', async () => {
      await start(world)
      const file = await added('ada', t.agent)
      expect(await says('ada', t.agent, file)).toBeLessThan(300)
      expect(told()).toContain(SECRET)
      expect(told()).toContain('pots.txt')
      expect(told()).toContain(file)
    })

    test('one sent again after a lost answer is the same file, and the others are not', async () => {
      await start(world)
      const sends = async (person: string, upload: string) => {
        const { status, text } = await t.sends(
          person,
          `/api/conversations/${t.agent}/files?name=pots.txt&upload=${upload}`,
          new TextEncoder().encode(SECRET),
        )
        return [status, (JSON.parse(text) as { id: string }).id] as const
      }
      const [status, first] = await sends('ada', 'one')
      expect(status).toBe(201)
      expect(await sends('ada', 'one')).toEqual([201, first])
      const { token } = await link('use')
      await t.opens('writer', token)
      const others = [(await sends('ada', 'two'))[1], (await sends('writer', 'one'))[1]]
      expect(new Set([first, ...others]).size).toBe(3)
      const path = `/api/conversations/${t.agent}/files`
      expect((await ok<{ files: unknown[] }>('ada', 'GET', path)).files).toHaveLength(3)
    })

    test('a long one is cut, and the model reads that it is', async () => {
      await start(world)
      const file = await added('ada', t.agent, `${'a '.repeat(80_000)}THE END`)
      await says('ada', t.agent, file)
      expect(told()).toContain('more characters')
      expect(told()).not.toContain('THE END')
    })

    test('someone who may not read the conversation gets nothing of it', async () => {
      await start(world)
      const file = await added('ada', t.agent)
      const { id: own } = await ok<{ id: string }>('bob', 'POST', '/api/agents', { name: 'Mine' })
      expect((await t.as('bob', 'GET', `/api/files/${file}`)).status).toBe(404)
      expect((await t.as('bob', 'GET', `/api/conversations/${t.agent}/files`)).status).toBe(404)
      expect((await adds('bob', t.agent)).status).toBe(404)
      // Its name written in a conversation of Bob's opens it for neither Bob nor their model.
      await says('bob', own, file)
      expect(told()).not.toContain(SECRET)
      expect(told()).not.toContain('pots.txt')
      const kept = await t.as('bob', 'POST', `/api/conversations/${own}/shelf/files`, { file })
      expect(kept.status).toBeGreaterThanOrEqual(400)
      expect((await t.as('bob', 'GET', `/api/files/${file}`)).status).toBe(404)
    })

    test('a guest reads and adds files as their link lets them, and no more once it is closed', async () => {
      await start(world)
      // The answers are read as JSON here, so the file is a text between quotation marks.
      const file = await added('ada', t.agent, JSON.stringify(SECRET))
      const reads = async (person: string) =>
        (await t.as(person, 'GET', `/api/files/${file}`)).status
      const see = await link('see')
      const use = await link('use')
      await t.opens('reader', see.token)
      await t.opens('writer', use.token)
      expect([await reads('reader'), await reads('writer'), await reads('stranger')]).toEqual([
        200, 200, 404,
      ])
      expect((await adds('reader', t.agent, 'x')).status).toBe(403)
      expect((await adds('writer', t.agent, 'From a guest.')).status).toBe(201)
      for (const { id } of [see, use])
        await ok('ada', 'DELETE', `/api/access/agent/${t.agent}/links/${id}`)
      expect(await reads('reader')).toBeGreaterThanOrEqual(401)
      expect(await reads('writer')).toBeGreaterThanOrEqual(401)
      expect((await adds('writer', t.agent, 'Once more.')).status).toBeGreaterThanOrEqual(401)
    })
  })
