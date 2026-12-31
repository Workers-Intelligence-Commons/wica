// The voice as those of a conversation live it (ADR 0103), over each way Wica is deployed, with an
// invented provider: what it costs is counted once, a bank holds it, and whoever may not write in
// the conversation gets nothing of it.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { NANO } from '../../src/spending/port.ts'
import { rowsFrom } from '../../src/storage.ts'
import { spendingWorlds, type SpendingWorld } from '../fixtures/spending-world.ts'
import { recording } from './recording.ts'

setDefaultTimeout(60_000)

let t: SpendingWorld
afterEach(() => t.close())

const ok = async <A = never>(person: string, method: string, path: string, body?: unknown) => {
  const answer = await t.as(person, method, path, body)
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`)
  return answer.body as A
}
const connects = (person: string) =>
  ok(person, 'PUT', '/api/models/access/person/mistral/key', { key: 'sk-of-the-voice' })
const at = (room: string, what = '') => `/api/conversations/${room}/voice${what}`
const dictate = (person: string, room: string, seconds = 6) =>
  t.sends(person, at(room, '/dictation'), recording(seconds), 'audio/wav')
const listen = (person: string, room: string, item: string, part = 0) =>
  t.sends(person, at(room, '/reading'), JSON.stringify({ item, part, language: 'fr' }))
const rows = () =>
  rowsFrom<{ amount: number | string; seconds: number; characters: number; state: string }>(
    t.db,
    sql`select amount, seconds, characters, state from spendings where used_for = 'voice' order by at`,
  )
const voiced = () => t.net.calls.filter(({ url }) => url.includes('/audio/'))
/** An answer of the Wicamarade to a message of `person`, by its id. */
async function answered(person = 'ada'): Promise<string> {
  await ok(person, 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Hello.' })
  await t.settle()
  // As the interface knows it: by its item in the conversation's stream.
  const { entries } = await ok<{ entries: { value: { item: { id: string; kind: string } } }[] }>(
    'ada',
    'GET',
    `/api/streams/${encodeURIComponent(conversationStream(t.agent))}`,
  )
  return entries.map(({ value }) => value.item).find(({ kind }) => kind === 'text')!.id
}

for (const [name, world] of Object.entries(spendingWorlds))
  describe(name, () => {
    test('has no part until someone who pays has a key for it', async () => {
      t = await world({})
      expect(await ok('ada', 'GET', at(t.agent))).toEqual({
        dictates: false,
        reads: false,
      } as never)
      expect((await dictate('ada', t.agent)).status).toBe(409)
      expect(voiced()).toEqual([])
      await connects('ada')
      expect(await ok('ada', 'GET', at(t.agent))).toEqual({ dictates: true, reads: true } as never)
      expect(await ok('ada', 'GET', '/api/voice')).toEqual({ dictates: true, reads: true } as never)
    })

    test('a dictation gives words, and costs its seconds once', async () => {
      t = await world({})
      await connects('ada')
      const said = await dictate('ada', t.agent, 6)
      expect([said.status, said.text]).toEqual([200, '{"text":"Water the beans."}'])
      const [row, ...more] = await rows()
      expect(more).toEqual([])
      // Six seconds at $0.0035 a minute.
      expect(row).toMatchObject({ seconds: 6, characters: 0, state: 'settled' })
      expect(Number(row!.amount)).toBe(Math.ceil(0.00035 * NANO))
      expect((await t.sends('ada', '/api/voice/dictation', recording(1), 'audio/wav')).status).toBe(
        200,
      )
      expect(await rows()).toHaveLength(2)
    })

    test('what a provider refuses costs nothing, and what it never answered stays counted', async () => {
      t = await world({})
      await connects('ada')
      t.net.voice = () => new Response('no', { status: 429 })
      expect((await dictate('ada', t.agent)).status).toBe(502)
      expect(await rows()).toEqual([])
      t.net.voice = () => {
        throw new TypeError('the line was cut')
      }
      expect((await dictate('ada', t.agent)).status).toBe(502)
      expect(await rows()).toMatchObject([{ seconds: 6, state: 'estimate' }])
    })

    test('says an answer of the conversation, and nothing the caller made up', async () => {
      t = await world({})
      await connects('ada')
      const item = await answered()
      const heard = await listen('ada', t.agent, item)
      expect(heard).toMatchObject({ status: 200, type: 'audio/mpeg', parts: '1', text: 'sound' })
      expect(voiced().at(-1)!.body).toMatchObject({ input: 'Hello.', voice_id: 'anne' })
      expect(await rows()).toMatchObject([{ characters: 6, seconds: 0 }])
      expect((await listen('ada', t.agent, 'made-up')).status).toBe(404)
      expect((await listen('ada', t.agent, item, 7)).status).toBe(400)
      const free = JSON.stringify({ text: 'Say this for free.', item: 3 })
      expect((await t.sends('ada', at(t.agent, '/reading'), free)).status).toBe(400)
      expect(await rows()).toHaveLength(1)
    })

    test('is asked by whoever speaks or listens, whoever else wrote what is said', async () => {
      t = await world({})
      await connects('ada')
      const bob = { with: { kind: 'person', id: 'bob' } }
      await ok('ada', 'PUT', `/api/access/agent/${t.agent}`, { ...bob, level: 'use' })
      const item = await answered('bob')
      await ok('ada', 'DELETE', `/api/access/agent/${t.agent}`, bob)
      expect((await listen('ada', t.agent, item)).status).toBe(200)
      expect((await dictate('ada', t.agent)).status).toBe(200)
      const by = await rowsFrom<{ asked_by: string }>(
        t.db,
        sql`select asked_by from spendings where used_for = 'voice'`,
      )
      expect(by.map((row) => row.asked_by)).toEqual(['ada', 'ada'])
    })

    test('refuses a recording whose length is not what it says', async () => {
      t = await world({})
      await connects('ada')
      const long = recording(60)
      new DataView(long.buffer).setUint32(40, 32_000, true)
      expect((await t.sends('ada', at(t.agent, '/dictation'), long, 'audio/wav')).status).toBe(400)
      expect(
        (await t.sends('ada', at(t.agent, '/dictation'), recording(601), 'audio/wav')).status,
      ).toBe(400)
      expect(voiced()).toEqual([])
      expect(await rows()).toEqual([])
    })

    test('someone who may not write in the conversation has none of it, and spends nothing', async () => {
      t = await world({})
      await connects('ada')
      const item = await answered()
      const nothing = async (status: number) => {
        expect((await dictate('bob', t.agent)).status).toBe(status)
        expect((await listen('bob', t.agent, item)).status).toBe(status)
        expect(voiced()).toEqual([])
        expect(await rows()).toEqual([])
      }
      await nothing(404)
      expect((await t.as('bob', 'GET', at(t.agent))).status).toBe(404)
      // Bob has a key of his own: it opens nothing of Ada's.
      await connects('bob')
      await nothing(404)
      const { token } = await ok<{ token: string }>(
        'ada',
        'POST',
        `/api/access/agent/${t.agent}/links`,
        { level: 'see' },
      )
      await t.opens('stranger', token)
      expect((await dictate('stranger', t.agent)).status).toBe(403)
      expect((await listen('stranger', t.agent, item)).status).toBe(403)
      expect(await ok('stranger', 'GET', at(t.agent))).toEqual({
        dictates: false,
        reads: false,
      } as never)
      expect(voiced()).toEqual([])
    })

    test('a guest who may write there has it, for so many calls a day', async () => {
      t = await world({
        settings: { limits: { dailyWakes: 100, guestDailyMessages: 2, fileMaxMb: 100 } },
      })
      await connects('ada')
      const { token } = await ok<{ token: string }>(
        'ada',
        'POST',
        `/api/access/agent/${t.agent}/links`,
        { level: 'use' },
      )
      await t.opens('stranger', token)
      const all = [1, 2, 3].map(() => dictate('stranger', t.agent, 1))
      const statuses = (await Promise.all(all)).map(({ status }) => status)
      expect(statuses.filter((status) => status === 200)).toHaveLength(2)
      expect(await rows()).toHaveLength(2)
    })

    test('a bank pays for it and is never passed, by many calls at the same instant', async () => {
      t = await world({})
      await connects('ada')
      // Room for two dictations of a minute.
      const bank = await ok<{ id: string }>('ada', 'POST', '/api/banks', {
        name: 'Friends',
        provider: 'mistral',
        amount: 0.01,
        perPerson: null,
      })
      const { token } = await ok<{ token: string }>(
        'ada',
        'POST',
        `/api/access/bank/${bank.id}/links`,
        { level: 'use' },
      )
      await t.opens('stranger', token)
      const room = (await ok<{ id: string }>('stranger', 'POST', '/api/agents', { name: 'Mine' }))
        .id
      const all = await Promise.all([1, 2, 3, 4, 5].map(() => dictate('stranger', room, 60)))
      expect(all.filter(({ status }) => status === 200)).toHaveLength(2)
      const { spent } = await ok<{ spent: number }>('ada', 'GET', `/api/banks/${bank.id}`)
      expect(spent).toBeCloseTo(0.007, 9)
      expect(t.answers.join()).not.toContain('sk-of-the-voice')
      // Taken back, it pays for nothing more.
      await ok('ada', 'DELETE', `/api/banks/${bank.id}`)
      expect((await dictate('stranger', room, 1)).status).not.toBe(200)
    })
  })
