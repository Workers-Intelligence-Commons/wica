// The Wicamarades of two people that work together (ADR 0082): Bob lets Ada talk to his, so hers may
// write to it and she may take it into a channel. It then does for her what sharing it gives, and
// nothing more of what Bob has.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { acquainted } from './fixtures/contacts.ts'
import { BEGUN, HOLDS } from './fixtures/holds.ts'
import { arrive } from './fixtures/signed-in.ts'
import {
  type Answer,
  everywhere,
  FIRST_SAYS,
  obedient,
  type Person,
  type World,
} from './fixtures/two-people.ts'

setDefaultTimeout(60_000)

const withAda = { with: { kind: 'person', id: 'ada' } }

/** What has a Wicamarade write a note of its own, which shows that it ran. */
const note = (path: string) => `CALL save_note ${JSON.stringify({ path, text: 'It ran.' })}`

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<Person, Record<string, string>>
    let bobs: string

    async function as(
      person: Person,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> {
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
      expect(`${method} ${path} ${answer.status < 300 ? 'done' : JSON.stringify(answer)}`).toBe(
        `${method} ${path} done`,
      )
      return answer.body
    }
    const read = async (id: string, person: Person = 'ada') =>
      JSON.stringify(await does(person, 'GET', `/api/conversations/${id}/messages`))
    /** What the conversation says more once `person` has written `text` and everything settled. */
    const says = async (person: Person, text: string, id = t.agent) => {
      const before = (await read(id, person)).length
      await does(person, 'POST', `/api/conversations/${id}/messages`, { text })
      await t.settle()
      return (await read(id, person)).slice(before - 1)
    }
    const share = () =>
      does('bob', 'PUT', `/api/access/agent/${bobs}`, { ...withAda, level: 'use' })
    const unshare = () => does('bob', 'DELETE', `/api/access/agent/${bobs}`, withAda)
    /** Has Ada's Wicamarade write `text` to Bob's: the conversation of the two, or nothing. */
    const writes = async (text: string) =>
      /Got: \{\\*"conversation\\*":\\*"([^"\\]+)/u.exec(
        await says('ada', `CALL write_to_agent ${JSON.stringify({ agent: bobs, text })}`),
      )?.[1]
    const kept = async (path: string) =>
      (
        await as(
          'bob',
          'GET',
          `/api/notes/note?path=${encodeURIComponent(`agent/${bobs}/${path}`)}`,
        )
      ).status === 200
    /** A question of Bob's without a Wicamarade, which holds what Ada may not read. */
    const secret = async () => {
      const { id } = await does('bob', 'POST', '/api/conversations', {
        parts: [{ type: 'text', text: 'My salary is pelican.' }],
      })
      await t.settle()
      return `CALL read_conversation ${JSON.stringify({ id })}`
    }

    /** What waits for Bob. */
    const waiting = async () =>
      ((await does('bob', 'GET', '/api/requests')).requests as { callId: string }[]) ?? []

    const channelOf = async (agents: readonly string[]) => {
      const { id } = await does('ada', 'POST', '/api/channels', { name: 'Garden', agents })
      await t.settle()
      return id as string
    }
    /** Who is in the channel. */
    const there = async (id: string) =>
      (await does('ada', 'PATCH', `/api/channels/${id}`, { name: 'Garden' })).members

    beforeEach(async () => {
      t = await compose(obedient)
      headers = {
        ada: await arrive(t.ports.auth, 'ada'),
        bob: await arrive(t.ports.auth, 'bob'),
        dora: await arrive(t.ports.auth, 'dora'),
      }
      bobs = (await does('bob', 'POST', '/api/agents', { name: 'Gardener' })).id as string
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    test("a Wicamarade writes to nobody's its person may not talk to", async () => {
      expect(await writes(note('own/ran.md'))).toBeUndefined()
      await t.settle()
      expect(await kept('ran.md')).toBe(false)
    })

    describe('once Bob lets Ada talk to his', () => {
      beforeEach(share)

      test('hers writes to it, is answered, and gets nothing more of what Bob has', async () => {
        const order = await secret()
        const channel = (await writes(note('own/ran.md'))) ?? ''
        expect(await kept('ran.md')).toBe(true)
        expect(await read(channel)).toContain('Got: ')
        expect(await writes(order)).toBe(channel)
        expect(await read(channel)).not.toContain('pelican')
        // The same Wicamarade reads it for Bob.
        expect(await says('bob', order, bobs)).toContain('pelican')
      })

      test('it writes nothing on once Bob takes that back', async () => {
        const channel = (await writes(note('own/first.md'))) ?? ''
        await unshare()
        expect(await writes(note('own/second.md'))).toBeUndefined()
        await does('ada', 'POST', `/api/conversations/${channel}/messages`, {
          text: `@Gardener ${note('own/third.md')}`,
        })
        await t.settle()
        expect([await kept('first.md'), await kept('second.md'), await kept('third.md')]).toEqual([
          true,
          false,
          false,
        ])
      })

      test('Ada takes it into a channel, where what she asks reaches nothing more', async () => {
        const order = await secret()
        const channel = await channelOf([t.agent, bobs])
        await says('ada', `@Gardener ${note('own/ran.md')}`, channel)
        expect(await kept('ran.md')).toBe(true)
        expect(await says('ada', `@Gardener ${order}`, channel)).not.toContain('pelican')
      })

      test("what Bob asks it there is his, and is Ada's too once she has it answered again", async () => {
        const { id } = await does('bob', 'POST', '/api/conversations', {
          parts: [{ type: 'text', text: 'The gate is pelican.' }],
        })
        await t.settle()
        const channel = await channelOf([t.agent, bobs])
        await does('ada', 'PUT', `/api/access/channel/${channel}`, {
          with: { kind: 'person', id: 'bob' },
          level: 'use',
        })
        const order = `CALL read_conversation ${JSON.stringify({ id })}`
        expect(await says('bob', `@Gardener ${order}`, channel)).toContain('pelican')
        await says('bob', 'It is flamingo now.', id as string)
        const { items } = (await does('ada', 'GET', `/api/conversations/${channel}/messages`)) as {
          items: { id: string }[]
        }
        await does('ada', 'POST', `/api/conversations/${channel}/rewrite`, {
          itemId: items.at(-1)?.id,
        })
        await t.settle()
        const after = await read(channel)
        expect(after).toContain('Got: ')
        expect(after).not.toContain('flamingo')
      })

      test('someone Bob did not let talk to it reads so, instead of waiting for an answer', async () => {
        const channel = await channelOf([t.agent, bobs])
        const dora = { with: { kind: 'person', id: 'dora' }, level: 'use' }
        await acquainted(t.ports, 'ada', 'dora')
        await does('ada', 'PUT', `/api/access/channel/${channel}`, dora)
        const said = await says('dora', `@Gardener ${note('own/ran.md')}`, channel)
        expect(await kept('ran.md')).toBe(false)
        expect(said).toContain('“Gardener” does not answer this message')
        // Bob lets Ada talk to it, so she is answered.
        expect(await says('ada', '@Gardener hello.', channel)).not.toContain('does not answer')
      })

      test('it leaves the channel with its access', async () => {
        const channel = await channelOf([t.agent, bobs])
        await unshare()
        await t.settle()
        expect(await there(channel)).toEqual([t.agent])
      })

      test('it leaves the channel when Bob erases it', async () => {
        const channel = await channelOf([t.agent, bobs])
        await does('bob', 'DELETE', `/api/conversations/${bobs}`)
        await does('bob', 'DELETE', `/api/trash/${bobs}`)
        expect(await there(channel)).toEqual([t.agent])
        expect(await says('ada', '@Vie-perso hello.', channel)).toContain('Noted.')
      })

      test('it writes back to hers in the same conversation, once Ada lets Bob talk to hers', async () => {
        const channel = (await writes(note('own/ran.md'))) ?? ''
        const back = `CALL write_to_agent ${JSON.stringify({ agent: t.agent, text: 'The roses are cut.' })}`
        expect(await says('bob', back, bobs)).not.toContain(channel)
        await does('ada', 'PUT', `/api/access/agent/${t.agent}`, {
          with: { kind: 'person', id: 'bob' },
          level: 'use',
        })
        expect(await says('bob', back, bobs)).toContain(channel)
        expect(await read(channel)).toContain('The roses are cut.')
      })

      test('both answer in the channel, and each branch of it goes on as it was', async () => {
        const channel = await channelOf([t.agent, bobs])
        const both = `@Gardener @Vie-perso ${note('own/ran.md')}`
        expect((await says('ada', both, channel)).split('Got: ')).toHaveLength(3)
        const { items } = (await does('ada', 'GET', `/api/conversations/${channel}/messages`)) as {
          items: { id: string; kind: string }[]
        }
        const first = items.find(({ kind }) => kind === 'message')?.id
        await does('ada', 'POST', `/api/conversations/${channel}/rewrite`, {
          itemId: first,
          text: `@Gardener ${note('own/other.md')}`,
        })
        await t.settle()
        expect(await kept('other.md')).toBe(true)
        expect(await read(channel)).not.toContain('own/ran.md')
        await does('ada', 'PUT', `/api/conversations/${channel}/branch`, { journal: channel })
        await t.settle()
        const again = await says('ada', `@Gardener ${note('own/again.md')}`, channel)
        expect(again).toContain('Got: ')
        const seat = await read(`${channel}:${bobs}`, 'bob')
        expect([seat.includes('own/ran.md'), seat.includes('own/other.md')]).toEqual([true, false])
      })

      test("what it asks waits for Bob, whom no sentence of Ada's answers for", async () => {
        const everything = { kind: 'person', personId: 'bob' } as const
        expect((await t.ports.permissions.set(everything, {}, 'ask')).ok).toBe(true)
        const channel = await channelOf([t.agent, bobs])
        const order = { path: 'own/asked.md', text: 'It ran.' }
        await says('ada', `@Gardener CALL save_note ${JSON.stringify(order)}`, channel)
        const [request] = await waiting()
        expect(request).toBeDefined()
        await says('ada', '@Vie-perso no.', channel)
        expect(await waiting()).toEqual([request!])
      })

      test('Bob answers what his asks there with a sentence, and all see that it waits', async () => {
        const everything = { kind: 'person', personId: 'bob' } as const
        expect((await t.ports.permissions.set(everything, {}, 'ask')).ok).toBe(true)
        const channel = await channelOf([t.agent, bobs])
        const order = { path: 'own/asked.md', text: 'It ran.' }
        await says('ada', `@Gardener CALL save_note ${JSON.stringify(order)}`, channel)
        const now = () => does('ada', 'GET', `/api/conversations/${channel}/now`)
        expect(await now()).toEqual({ working: [], waiting: [bobs] })
        await does('ada', 'PUT', `/api/access/channel/${channel}`, {
          with: { kind: 'person', id: 'bob' },
          level: 'use',
        })
        // Both read whose each one is, wherever they are kept.
        for (const person of ['ada', 'bob'] as const) {
          const { agents } = (await does(person, 'GET', '/api/around')) as { agents: object[] }
          expect(agents).toContainEqual({ id: t.agent, name: 'Vie perso', owner: 'ada' })
          expect(agents).toContainEqual({ id: bobs, name: 'Gardener', owner: 'bob' })
        }
        await says('bob', 'No, leave it.', channel)
        expect(await waiting()).toEqual([])
        expect(await now()).toEqual({ working: [], waiting: [] })
        expect(await kept('asked.md')).toBe(false)
        expect(await read(`${channel}:${bobs}`, 'bob')).toContain('No, leave it.')
      })

      test('the two call each other there by their @, and one that is only named reads', async () => {
        const channel = await channelOf([t.agent, bobs])
        const seat = () => read(`${channel}:${bobs}`, 'bob')
        await says('ada', 'Gardener would know.', channel)
        expect(await seat()).toContain('Gardener would know.')
        expect((await read(channel)).split('Noted.')).toHaveLength(1)
        // Hers calls his in what it answers: his answers, for Ada.
        const answers = { path: 'own/@Gardener.md', text: 'It ran.' }
        await says('ada', `@Vie-perso CALL save_note ${JSON.stringify(answers)}`, channel)
        const said = await read(channel)
        expect(said).toContain('Got: ')
        expect(await seat()).toContain('@Gardener')
      })

      test('a reply of his that someone stops is never posted, even once a stop is taken up', async () => {
        const channel = await channelOf([t.agent, bobs])
        await does('ada', 'POST', `/api/conversations/${channel}/messages`, {
          text: `@Gardener ${HOLDS}`,
        })
        const seat = `/api/conversations/${encodeURIComponent(`${channel}:${bobs}`)}/messages`
        const his = async () => JSON.stringify((await as('bob', 'GET', seat)).body)
        for (let tries = 0; tries < 200 && !(await his()).includes(HOLDS); tries++)
          await Bun.sleep(10)
        await Bun.sleep(100)
        await does('ada', 'POST', `/api/conversations/${channel}/interrupt`)
        await t.settle()
        expect(await his()).toContain(BEGUN)
        for (const person of ['bob', 'ada'] as const) await t.apart?.alarm(person)
        await t.settle()
        expect(await read(channel)).not.toContain(BEGUN)
      })

      test('erasing the channel erases what it kept of it there', async () => {
        const channel = await channelOf([t.agent, bobs])
        await says('ada', '@Gardener hello.', channel)
        const seat = `/api/conversations/${encodeURIComponent(`${channel}:${bobs}`)}/messages`
        expect((await as('bob', 'GET', seat)).status).toBe(200)
        await does('ada', 'DELETE', `/api/conversations/${channel}`)
        await does('ada', 'DELETE', `/api/trash/${channel}`)
        await t.settle()
        expect((await as('bob', 'GET', seat)).status).toBe(404)
        expect(await says('bob', 'Hello.', bobs)).toContain('Noted.')
      })

      // Only agents apart reach one another by requests, which a stop of one object cuts.
      for (const how of ['lost', 'unanswered'] as const)
        for (const step of ['welcome', 'hand', 'say'] as const)
          test.if(composition.startsWith('each person apart'))(
            `a request to ${step} that is ${how} goes again, once`,
            async () => {
              let left = 1
              t.apart?.failing((path) =>
                path.endsWith(`/${step}`) && left-- > 0 ? how : undefined,
              )
              const channel = await channelOf([t.agent, bobs])
              await says('ada', `@Gardener ${note('own/ran.md')}`, channel)
              for (const person of ['ada', 'bob', 'ada'] as const) {
                t.apart?.later(16_000)
                await t.apart?.alarm(person)
                await t.settle()
              }
              expect(left).toBeLessThan(1)
              expect(await kept('ran.md')).toBe(true)
              expect((await read(channel)).split('Got: ')).toHaveLength(2)
              const seat = await read(`${channel}:${bobs}`, 'bob')
              expect(seat.split('You are in a channel')).toHaveLength(2)
              expect(seat.split('CALL save_note')).toHaveLength(2)
              // Nothing is left to do, so no alarm rings for it any more.
              await t.apart?.alarm('ada')
              await t.apart?.alarm('bob')
              expect([t.apart?.lastAlarm.get('ada'), t.apart?.lastAlarm.get('bob')]).toEqual([
                null,
                null,
              ])
            },
          )

      test('the channel says why nobody answers once the access ends while a message waits', async () => {
        const channel = await channelOf([t.agent, bobs])
        await does('bob', 'PATCH', `/api/agents/${bobs}`, { stopped: true })
        await says('ada', '@Gardener are you there?', channel)
        expect(await read(channel)).not.toContain('does not answer this message')
        await unshare()
        await t.settle()
        await does('bob', 'PATCH', `/api/agents/${bobs}`, { stopped: false })
        await t.settle()
        expect((await read(channel)).split('does not answer this message')).toHaveLength(2)
      })

      if (composition.includes('apart')) {
        /** Rings each alarm at its moment for `hours`, and says how many times one rang. */
        const passes = async (hours: number) => {
          const apart = t.apart!
          let rung = 0
          for (let ms = 0; ms < hours * 3_600_000; ms += 5_000) {
            apart.later(5_000)
            clock += 5_000
            for (const person of ['ada', 'bob'] as const) {
              const at = apart.lastAlarm.get(person)
              if (at == null || at.getTime() > Date.now() + elapsed + ms + 5_000) continue
              rung++
              await apart.alarm(person)
              await t.settle()
            }
          }
          elapsed += hours * 3_600_000
          return rung
        }
        let elapsed = 0
        /** How far the alarms went, in milliseconds. */
        let clock = 0
        beforeEach(() => void ([elapsed, clock] = [0, 0]))

        for (const step of ['hand', 'say'])
          test(`a place that never answers to ${step} is asked less and less, then no more, and it is said`, async () => {
            const channel = await channelOf([t.agent, bobs])
            const asked: number[] = []
            t.apart?.failing((path) => {
              if (!path.endsWith(`/${step}`)) return undefined
              asked.push(clock)
              return 'lost'
            })
            await says('ada', `@Gardener ${note('own/ran.md')}`, channel)
            expect(asked).toHaveLength(1)
            await passes(2)
            expect(asked.length).toBeGreaterThan(4)
            expect(asked.length).toBeLessThan(12)
            // Each wait is much longer than the one before it, up to a good part of an hour.
            const waits = asked.slice(1).map((at, i) => at - (asked[i] ?? 0))
            for (const [i, wait] of waits.slice(1).entries())
              expect(wait).toBeGreaterThan(1.5 * (waits[i] ?? 0))
            expect(waits.at(-1)).toBeGreaterThan(20 * 60_000)
            const seen = [...asked]
            await passes(3)
            expect(asked).toEqual(seen)
            t.apart?.failing(() => undefined)
            const told =
              step === 'hand' ? await read(channel) : await read(`${channel}:${bobs}`, 'bob')
            expect(told.split('could not be reached for an hour')).toHaveLength(2)
          })

        test('an answer its channel did not take is not posted under a message changed since', async () => {
          const channel = await channelOf([t.agent, bobs])
          t.apart?.failing((path) => (path.endsWith('/say') ? 'lost' : undefined))
          await says('ada', `@Gardener ${note('own/ran.md')}`, channel)
          t.apart?.failing(() => undefined)
          const { items } = (await does(
            'ada',
            'GET',
            `/api/conversations/${channel}/messages`,
          )) as {
            items: { id: string; kind: string }[]
          }
          await does('ada', 'POST', `/api/conversations/${channel}/rewrite`, {
            itemId: items.find(({ kind }) => kind === 'message')?.id,
            text: `@Gardener ${note('own/other.md')}`,
          })
          await t.settle()
          await passes(1)
          const now = await read(channel)
          expect(now).toContain('own/other.md')
          expect(now.split('Got: ')).toHaveLength(2)
          expect(now).not.toContain('own/ran.md')
        })

        test('an answer its channel did not take is not posted once someone stopped the channel', async () => {
          const channel = await channelOf([t.agent, bobs])
          t.apart?.failing((path) => (path.endsWith('/say') ? 'lost' : undefined))
          await says('ada', `@Gardener ${note('own/ran.md')}`, channel)
          t.apart?.failing(() => undefined)
          await does('ada', 'POST', `/api/conversations/${channel}/interrupt`)
          await t.settle()
          await passes(1)
          expect(await read(channel)).not.toContain('Got: ')
        })

        test('one that waits for Bob is looked at once, and answers the channel once he agrees', async () => {
          const channel = await channelOf([t.agent, bobs])
          await says('ada', `@Gardener ${note('own/general.md')}`, channel)
          const [request] = await waiting()
          expect(await passes(0.2)).toBeLessThan(4)
          await does('bob', 'POST', `/api/conversations/${channel}:${bobs}/decisions`, {
            callId: request?.callId,
            decision: { answer: 'allow' },
          })
          await t.settle()
          expect((await read(channel)).split('Got: ')).toHaveLength(2)
        })

        test('what an agent said before it asks for leave is not taken for its reply', async () => {
          const channel = await channelOf([t.agent, bobs])
          await says('ada', `@Gardener ${FIRST_SAYS} ${note('own/general.md')}`, channel)
          expect(await waiting()).toHaveLength(1)
          const before = await read(channel)
          for (let i = 0; i < 4; i++) {
            t.apart?.later(16_000)
            await t.apart?.alarm('bob')
            await t.settle()
          }
          expect(await read(channel)).toBe(before)
          expect(before.split(FIRST_SAYS)).toHaveLength(2)
        })

        test('the end of an access that is lost on its way is sent again, unless it is given back', async () => {
          const channel = await channelOf([t.agent, bobs])
          const members = () => there(channel)
          for (const isGone of [false, true]) {
            t.apart?.failing((path) => (path.endsWith('/leave') ? 'lost' : undefined))
            await unshare()
            await t.settle()
            expect(await members()).toContain(bobs)
            t.apart?.failing(() => undefined)
            if (!isGone) await share()
            t.apart?.later(16_000)
            await t.apart?.alarm('bob')
            await t.settle()
            expect(((await members()) as string[]).includes(bobs)).toBe(!isGone)
          }
        })
      }
    })
  })
