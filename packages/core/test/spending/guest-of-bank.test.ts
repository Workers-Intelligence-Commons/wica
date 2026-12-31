// What someone without an account may not do though a bank pays for them (ADR 0089), and what counts
// in their day.

import { afterEach, beforeEach, expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { countAnswers } from '../../src/authz/daily.ts'
import { ok as okay } from '../../src/result.ts'
import { openLink } from '../fixtures/guests.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { whole } from '../fixtures/whole-wica.ts'
import { json, responsesText } from '../models/fake-net.ts'

let t: Awaited<ReturnType<typeof whole>>
let calls = 0
let guest = ''
beforeEach(async () => {
  calls = 0
  const modelFetch = (async (input: string | URL | Request) => {
    const { url } = new Request(input)
    if (url.endsWith('/models')) return json({ data: [{ id: 'gpt-6.1-terra' }] })
    if (!url.endsWith('/responses')) throw new TypeError('fetch failed')
    calls++
    return responsesText('Hello.')
  }) as typeof fetch
  t = await whole({ modelFetch, noModel: true, guestDailyMessages: 2 })
  await does('ada', 'PUT', '/api/models/access/person/openai/key', { key: 'sk-of-ada' })
  const bank = await does('ada', 'POST', '/api/banks', {
    name: 'Friends',
    provider: 'openai',
    amount: 5,
  })
  const link = await does('ada', 'POST', `/api/access/bank/${bank.id}/links`, { level: 'use' })
  const opened = await t.wica.app.fetch(openLink('http://localhost', String(link.token)))
  guest = opened.headers.getSetCookie()[0]!.split(';')[0]!
})
afterEach(() => t.close())

const asks = async (who: string, method: string, path: string, body?: unknown) =>
  t.wica.app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(who === 'guest' ? { cookie: guest } : await arrive(t.ports.auth, who)),
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )
async function does(who: string, method: string, path: string, body?: unknown) {
  const answer = await asks(who, method, path, body)
  const text = await answer.text()
  if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${text}`)
  return (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
}

test('a guest of a bank has no username, no contact and no address that wakes a Wicamarade', async () => {
  const { id } = await does('guest', 'POST', '/api/agents', { name: 'Helper' })
  for (const [method, path, body] of [
    ['PUT', '/api/me/username', { username: 'someone-new' }],
    ['PUT', '/api/contacts/ada', {}],
    ['POST', `/api/agents/${id}/webhook`, undefined],
  ] as const)
    expect([path, (await asks('guest', method, path, body)).status]).toEqual([path, 403])
})

test('a guest who never comes back is not kept by what wakes their Wicamarade', async () => {
  const kept: string[] = []
  const count = countAnswers({
    authorization: {
      limits: async () => okay({ dailyMessages: 5 }),
      isGuest: async () => okay(true),
    } as never,
    guests: {
      forgetCountsBefore: async () => okay(undefined),
      count: async () => okay(true),
      markActive: async (id: string) => {
        kept.push(id)
        return okay(undefined)
      },
    } as never,
    now: () => new Date(),
  })
  await count(asPerson('g1'), true)
  expect(kept).toEqual([])
  await count(asPerson('g1'))
  expect(kept).toEqual(['g1'])
})

test('what wakes a Wicamarade of a guest counts in their day', async () => {
  const { id } = await does('guest', 'POST', '/api/agents', { name: 'Helper' })
  for (const note of ['One.', 'Two.', 'Three.'])
    await does('guest', 'POST', `/api/agents/${id}/timers`, { note, inMinutes: 1 })
  t.later(2)
  await t.wica.agents.tick()
  await t.settle()
  expect(calls).toBe(2)
  expect(
    (await asks('guest', 'POST', `/api/conversations/${id}/messages`, { text: 'Hi.' })).status,
  ).toBe(429)
})
