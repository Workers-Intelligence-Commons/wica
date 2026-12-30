// A message written without a network (ADR 0105), through the API a browser sends it by, on one server
// and with each person's agents apart: sent again it arrives once in the whole thread, only its writer
// sends it, and it answers no request its writer had not seen.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { acquainted } from './fixtures/contacts.ts'
import { guestThrough, linkTo } from './fixtures/guests.ts'
import { HOLDS } from './fixtures/holds.ts'
import { DEFAULT_SETTINGS } from '../src/settings/settings.ts'
import { arrive } from './fixtures/signed-in.ts'
import {
  type Answer,
  everywhere,
  obedient,
  type Person,
  type World,
} from './fixtures/two-people.ts'

setDefaultTimeout(60_000)

/** The message `n` of a guest. */
const ofGuest = (n: number) => ({ text: `Message ${n}.`, id: `of-a-guest-${n}` })
type Item = { readonly id: string; readonly kind: string; readonly text?: string }

/** What has a Wicamarade write a note of its own. */
const asksFor = (path: string) => `CALL save_note ${JSON.stringify({ path, text: 'It ran.' })}`

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<Person, Record<string, string>>
    let answered: number

    const as = async (
      person: Person,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> => {
      const response = await t.fetch(
        new Request(`http://localhost${path}`, {
          method,
          headers: {
            ...headers[person],
            'content-type': 'application/json',
            origin: 'http://localhost',
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const text = await response.text()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }
    const does = async (person: Person, method: string, path: string, body?: unknown) => {
      const answer = await as(person, method, path, body)
      if (answer.status >= 300) expect([method, path, answer]).toEqual([])
      return answer.body
    }
    const post = (room: string, body: object, person: Person = 'ada') =>
      as(person, 'POST', `/api/conversations/${room}/messages`, body)
    const sends = async (room: string, body: object) => {
      expect((await post(room, body)).status).toBeLessThan(300)
      await t.settle()
    }
    const said = async (room: string, person: Person = 'ada') =>
      (await does(person, 'GET', `/api/conversations/${encodeURIComponent(room)}/messages`))
        .items as Item[]
    const times = async (room: string, text: string) =>
      (await said(room)).filter((it) => it.kind === 'message' && it.text === text).length
    /** The last item of a journal as the page of `person` holds it. */
    const lastOf = async (journal: string, person: Person = 'ada') => {
      const stream = encodeURIComponent(conversationStream(journal))
      const { entries } = (await does(person, 'GET', `/api/streams/${stream}`)) as unknown as {
        entries: { value: { seq: number; item: { id: string } } }[]
      }
      return entries.map(({ value }) => value).toSorted((a, b) => b.seq - a.seq)[0]!.item.id
    }
    const waiting = async (person: Person = 'ada') =>
      ((await does(person, 'GET', '/api/requests')).requests as { callId: string }[]).map(
        ({ callId }) => callId,
      )

    beforeEach(async () => {
      answered = 0
      t = await compose((request) => {
        answered++
        return obedient(request)
      })
      headers = {
        ada: await arrive(t.ports.auth, 'ada'),
        bob: await arrive(t.ports.auth, 'bob'),
        dora: await arrive(t.ports.auth, 'dora'),
      }
      await acquainted(t.ports, 'ada', 'bob')
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    test('sent again, at once or later, it is taken and answered once', async () => {
      const body = { text: 'Hello from the train.', id: 'written-1' }
      await Promise.all([post(t.agent, body), post(t.agent, { ...body, again: true })])
      await t.settle()
      await sends(t.agent, { text: 'And then?', id: 'written-2' })
      await sends(t.agent, { ...body, again: true })
      expect(await times(t.agent, body.text)).toBe(1)
      expect(answered).toBe(2)
      // One that never arrived does, though the device says it may have.
      await sends(t.agent, { text: 'This one was lost.', id: 'written-3', again: true })
      expect(await times(t.agent, 'This one was lost.')).toBe(1)
      expect(answered).toBe(3)
    })

    test('sent again by a guest, it counts once in their day, also the last one of it', async () => {
      const { token } = await linkTo(t.ports, t.agent, 'ada')
      const base = 'http://localhost'
      const cookie = await guestThrough(async (request) => t.fetch(request), base, token)
      const writes = async (body: object) => {
        const answer = await t.fetch(
          new Request(`${base}/api/conversations/${t.agent}/messages`, {
            method: 'POST',
            headers: { cookie, 'content-type': 'application/json', origin: base },
            body: JSON.stringify(body),
          }),
        )
        await t.settle()
        return answer.status < 300 ? 'taken' : ((await answer.json()) as { error: string }).error
      }
      const { guestDailyMessages: most } = DEFAULT_SETTINGS.limits
      for (let n = 1; n <= most; n++) {
        expect([n, await writes(ofGuest(n))]).toEqual([n, 'taken'])
        // Its answer was lost on the way.
        expect([n, await writes({ ...ofGuest(n), again: true })]).toEqual([n, 'taken'])
      }
      expect(answered).toBe(most)
      expect(await writes(ofGuest(most + 1))).toBe('DailyLimitReached')
      expect(await writes({ ...ofGuest(most + 2), again: true })).toBe('DailyLimitReached')
    })

    test('it is found in every branch of the thread, shown or not', async () => {
      const late = { text: 'Written in a tunnel.', id: 'written-late' }
      await sends(t.agent, { text: 'First.', id: 'written-first' })
      const first = (await said(t.agent)).find(({ text }) => text === 'First.')!.id
      await sends(t.agent, late)
      const rewrite = {
        itemId: first,
        parts: [{ type: 'text', text: 'Changed.' }],
        id: 'edit-of-the-first',
      }
      await does('ada', 'POST', `/api/conversations/${t.agent}/rewrite`, rewrite)
      await t.settle()
      // The branch shown now does not hold it.
      expect(await times(t.agent, late.text)).toBe(0)
      const before = answered
      await sends(t.agent, { ...late, again: true })
      expect(await times(t.agent, late.text)).toBe(0)
      expect(answered).toBe(before)
      // Nor is one the newest branch holds taken again into the first one.
      const newer = { text: 'Written on a hill.', id: 'written-newer' }
      await sends(t.agent, newer)
      await does('ada', 'PUT', `/api/conversations/${t.agent}/branch`, { journal: t.agent })
      await t.settle()
      expect([await times(t.agent, late.text), await times(t.agent, newer.text)]).toEqual([1, 0])
      const then = answered
      await sends(t.agent, { ...newer, again: true })
      expect(await times(t.agent, newer.text)).toBe(0)
      expect(answered).toBe(then)
    })

    test('it is found while it waits for the reply under way', async () => {
      await post(t.agent, { text: HOLDS })
      // The reply is under way once the conversation holds what it answers.
      const begun = async () => JSON.stringify(await said(t.agent)).includes(HOLDS)
      for (let tries = 0; tries < 300 && !(await begun()); tries++) await Bun.sleep(10)
      const late = { text: 'Are you still there?', id: 'written-queued' }
      expect((await post(t.agent, late)).status).toBeLessThan(300)
      expect((await post(t.agent, { ...late, again: true })).status).toBeLessThan(300)
      await does('ada', 'POST', `/api/conversations/${t.agent}/interrupt`)
      await t.settle()
      expect(await times(t.agent, late.text)).toBe(1)
    })

    test('only its writer sends it, and nothing is kept of a refused one', async () => {
      const share = { with: { kind: 'person', id: 'bob' }, level: 'use' }
      await does('ada', 'PUT', `/api/access/agent/${t.agent}`, share)
      const body = { text: 'Of Ada.', id: 'written-by-ada', as: 'ada' }
      for (const again of [false, true]) {
        const his = await post(t.agent, { ...body, ...(again ? { again } : {}) }, 'bob')
        expect([his.status, his.body.error]).toEqual([401, 'Unauthenticated'])
      }
      await t.settle()
      expect(await times(t.agent, body.text)).toBe(0)
      expect(answered).toBe(0)
      // It still leaves as hers afterwards, and his own as his.
      await sends(t.agent, { ...body, again: true })
      expect(await times(t.agent, body.text)).toBe(1)
      const own = { text: 'Of Bob.', id: 'written-by-bob', as: 'bob' }
      expect((await post(t.agent, own, 'bob')).status).toBeLessThan(300)
      await t.settle()
      expect(await times(t.agent, own.text)).toBe(1)
    })

    test('it answers the request its writer had seen, and none that came after', async () => {
      await t.ports.permissions.set({ kind: 'person', personId: 'ada' }, {}, 'ask')
      await sends(t.agent, { text: 'Hello.' })
      const early = await lastOf(t.agent)
      await sends(t.agent, { text: asksFor('own/one.md') })
      const [asked] = await waiting()
      expect(asked).toBeString()
      const seen = await lastOf(t.agent)
      const late = { text: 'Good night.', id: 'written-before-it' }
      await sends(t.agent, { ...late, seen: [early] })
      expect(await waiting()).toEqual([asked!])
      // The same one again answers it no more.
      await sends(t.agent, { ...late, again: true })
      expect(await waiting()).toEqual([asked!])
      await sends(t.agent, { text: 'No, leave it.', seen: [seen] })
      expect(await waiting()).toEqual([])
      expect(await times(t.agent, late.text)).toBe(1)
    })

    test('in a channel, it answers only the requests of the seats its writer had seen', async () => {
      await t.ports.permissions.set({ kind: 'person', personId: 'ada' }, {}, 'ask')
      const { id: other } = await does('ada', 'POST', '/api/agents', { name: 'Gardener' })
      const { id } = await does('ada', 'POST', '/api/channels', {
        name: 'Garden',
        agents: [t.agent, other],
      })
      const channel = id as string
      await t.settle()
      await sends(channel, { text: '@Gardener hello.' })
      const seat = `${channel}:${other as string}`
      const early = [await lastOf(channel), await lastOf(seat)]
      await sends(channel, { text: `@Gardener ${asksFor('own/one.md')}` })
      const [asked] = await waiting()
      expect(asked).toBeString()
      const seen = [await lastOf(channel), await lastOf(seat)]
      await sends(channel, { text: 'Good night.', id: 'written-there', seen: early })
      expect(await waiting()).toEqual([asked!])
      await sends(channel, { text: 'Good night.', id: 'written-there', again: true })
      expect(await waiting()).toEqual([asked!])
      expect(await times(channel, 'Good night.')).toBe(1)
      await sends(channel, { text: 'No, leave it.', seen })
      expect(await waiting()).toEqual([])
    })
  })
