// What a person has seen of their conversations (ADR 0075), through Wica: the person alone says it,
// for their own conversations, and it goes with them when they are erased.

import { afterEach, expect, test } from 'bun:test'
import { givenMark } from '@workers-intelligence-commons/wica-client/api'
import { seatId } from '@workers-intelligence-commons/wica-client/protocol'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { sqliteSeenStore } from '../../src/seen/adapters/sqlite/store.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

let t: Whole
afterEach(async () => {
  await t.settle()
  await t.close()
})

const mark = (journal: string, upTo = 1) => ({ journal, upTo, alone: [] })
const marksOf = async (person: string) => {
  const seen = await sqliteSeenStore(t.db, sqliteSyncLog).of(person)
  if (!seen.ok) throw new Error('The marks could not be read.')
  return seen.value
}
/** The marks that say something was seen. */
const seenBy = async (person: string) =>
  (await marksOf(person)).filter(({ upTo, alone }) => upTo > 0 || alone.length > 0)
const send = async (person: string, body: unknown) => {
  const answer = await t.wica.app.request('/api/seen', {
    method: 'POST',
    headers: { ...(await signedIn(t.ports.auth, person)), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return answer.status
}

test('the person marks their own conversations, and nobody else’s', async () => {
  t = await whole()
  expect(await send('ada', { marks: [mark(t.agent, 3)] })).toBe(204)
  expect(await seenBy('ada')).toEqual([mark(t.agent, 3)])
  // Bob is in Acme with Ada: what he sends of her conversation is neither kept nor told.
  expect(await send('bob', { marks: [mark(t.agent, 9), mark('nothing')] })).toBe(204)
  expect(await seenBy('bob')).toEqual([])
  expect(await seenBy('ada')).toEqual([mark(t.agent, 3)])
  // A journal the conversation has not begun yet is none.
  expect(await send('ada', { marks: [mark(`${t.agent}~7`)] })).toBe(204)
  expect(await seenBy('ada')).toHaveLength(1)
})

test('what is shared with the person is theirs to mark, for as long as it is shared', async () => {
  t = await whole()
  const thing = { kind: 'agent', id: t.agent }
  const share = (service: string, level?: string) =>
    t.wica.services.byPerson(asPerson('ada'), service, {
      thing,
      with: { kind: 'person', id: 'bob' },
      ...(level ? { level } : {}),
    })
  await share('give_access', 'see')
  expect(await send('bob', { marks: [mark(t.agent, 2), mark(givenMark(t.agent))] })).toBe(204)
  expect(await seenBy('bob')).toEqual([mark(t.agent, 2), mark(givenMark(t.agent))])
  await share('take_access')
  await send('bob', { marks: [mark(t.agent, 5)] })
  expect(await seenBy('bob')).toContainEqual(mark(t.agent, 2))
})

test('a conversation begins with nothing seen, so what is said before any device opens is unread', async () => {
  t = await whole()
  expect(await marksOf('ada')).toContainEqual(mark(t.agent, 0))
  const { id } = (await t.wica.services.byPerson(asPerson('ada'), 'create_channel', {
    name: 'House',
    agents: [t.agent, t.other],
  })) as { id: string }
  // The seat of a Wicamarade in a channel is a conversation too.
  expect((await marksOf('ada')).map(({ journal }) => journal)).toContain(seatId(id, t.agent))
})

test('what is no mark is refused', async () => {
  t = await whole()
  for (const marks of [
    undefined,
    'all',
    [null],
    [{ journal: t.agent }],
    [mark(t.agent, -1)],
    [mark(t.agent, 1.5)],
    [{ ...mark(t.agent), alone: ['2'] }],
    Array.from({ length: 201 }, () => mark(t.agent)),
  ])
    expect(await send('ada', { marks })).toBe(400)
  expect(await seenBy('ada')).toEqual([])
})

test('no agent and no program marks for the person', async () => {
  t = await whole()
  const marks = [mark(t.agent)]
  const byAgent = await t.wica.services.call(await t.caller(t.agent, 'c1'), 'mark_seen', { marks })
  expect(byAgent).toMatchObject({ type: 'refused' })
  const key = (await t.wica.services.byPerson(asPerson('ada'), 'create_api_key', {
    name: 'Script',
    unasked: 'allow',
  })) as { token: string }
  const byProgram = await t.wica.app.request('/api/seen', {
    method: 'POST',
    headers: { authorization: `Bearer ${key.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ marks }),
  })
  expect(byProgram.status).toBe(403)
  expect(await seenBy('ada')).toEqual([])
})

test('erasing a conversation forgets what was seen of it', async () => {
  t = await whole()
  const ada = asPerson('ada')
  expect(await send('ada', { marks: [mark(t.agent), mark(t.other)] })).toBe(204)
  for (const service of ['trash_conversation', 'erase_conversation'])
    expect(
      await t.wica.services.byPerson(ada, service, { conversation: t.agent }),
    ).not.toBeInstanceOf(Refusal)
  expect(await seenBy('ada')).toEqual([mark(t.other)])
})
