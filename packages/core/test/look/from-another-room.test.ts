// An image hung from a room of someone else (ADR 0108), on one server and with each person's agents
// apart: whoever may read the room has a copy of it on their wall, which nothing done there takes
// away, and nobody else learns that it exists.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { FileView, LookView } from '@workers-intelligence-commons/wica-client/api'
import { acquainted } from '../fixtures/contacts.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { everywhere, obedient, type Person, type World } from '../fixtures/two-people.ts'

setDefaultTimeout(60_000)

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<'ada' | 'bob', Record<string, string>>
    let his: string

    const asks = async (person: 'ada' | 'bob', method: string, path: string, body?: unknown) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body)
      return t.fetch(
        new Request(`http://localhost/api${path}`, {
          method,
          headers: {
            ...headers[person],
            origin: 'http://localhost',
            ...(text === undefined
              ? {}
              : {
                  'content-type': typeof body === 'string' ? 'image/png' : 'application/json',
                  'content-length': String(text.length),
                }),
          },
          ...(text === undefined ? {} : { body: text }),
        }),
      )
    }
    const does = async (person: 'ada' | 'bob', method: string, path: string, body?: unknown) => {
      const answer = await asks(person, method, path, body)
      const text = await answer.text()
      if (answer.status >= 300) expect([method, path, answer.status, text]).toEqual([])
      return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>)
    }
    const sends = async (room: string, words: string) =>
      (
        (await does(
          'bob',
          'POST',
          `/conversations/${room}/files?name=cat.png`,
          words,
        )) as unknown as FileView
      ).id
    const shares = (person: 'ada' | 'bob', agent: string, to: Person, level: 'see' | 'use') =>
      does(person, 'PUT', `/access/agent/${agent}`, { with: { kind: 'person', id: to }, level })
    const pictureOn = async () => {
      const look = (await does('ada', 'GET', `/agents/${t.agent}/look`)) as unknown as LookView
      return look.room.picture?.file ?? null
    }
    const readBy = async (file: string) => {
      const answer = await asks('ada', 'GET', `/files/${file}`)
      return answer.status === 200 ? answer.text() : answer.status
    }

    beforeEach(async () => {
      t = await compose(obedient)
      headers = { ada: await arrive(t.ports.auth, 'ada'), bob: await arrive(t.ports.auth, 'bob') }
      await acquainted(t.ports, 'ada', 'bob')
      his = (await does('bob', 'POST', '/agents', { name: 'Gardener' })).id as string
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    test('whoever reads the room hangs a copy, and nobody else does', async () => {
      const file = await sends(his, 'his cat')
      const hangs = () => asks('ada', 'PUT', `/agents/${t.agent}/look/picture`, { file })
      const refused = await hangs()
      expect([refused.status, await refused.json()]).toEqual([404, { error: 'UnknownFile' }])
      expect(await pictureOn()).toBeNull()

      await shares('bob', his, 'ada', 'see')
      expect((await hangs()).status).toBe(200)
      const hung = (await pictureOn()) as string
      expect(hung).not.toBe(file)
      await does('bob', 'DELETE', `/files/${file}`)
      expect(await readBy(hung)).toBe('his cat')
    })

    test('a Wicamarade hangs one of a channel of someone else it is in', async () => {
      const hangs = (file: string) =>
        does('ada', 'POST', `/conversations/${t.agent}/messages`, {
          text: `CALL hang_picture ${JSON.stringify({ file })}`,
        })
      await shares('ada', t.agent, 'bob', 'use')
      const channel = (
        await does('bob', 'POST', '/channels', { name: 'Garden', agents: [t.agent, his] })
      ).id as string
      await does('bob', 'PUT', `/access/channel/${channel}`, {
        with: { kind: 'person', id: 'ada' },
        level: 'use',
      })
      await t.settle()
      // Its person reads the room of his, and it does not.
      await shares('bob', his, 'ada', 'see')
      await hangs(await sends(his, 'not its'))
      await t.settle()
      expect(await pictureOn()).toBeNull()
      await hangs(await sends(channel, 'for all'))
      await t.settle()
      expect(await readBy((await pictureOn()) ?? '')).toBe('for all')
    })
  })
