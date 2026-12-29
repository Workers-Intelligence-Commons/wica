// The buttons of a person (ADR 0100), by the API a browser uses and by the tools of their agents:
// each person has their own, for the rooms they may write in, and a button goes with its room.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { acquainted } from '../fixtures/contacts.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { everywhere, obedient, type Person, type World } from '../fixtures/two-people.ts'

setDefaultTimeout(60_000)

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<Person, Record<string, string>>

    beforeEach(async () => {
      t = await compose(obedient)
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

    const as = async (person: Person, method: string, path: string, body?: unknown) => {
      const response = await t.fetch(
        new Request(`http://localhost/api${path}`, {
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
      await t.settle()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }
    const make = (person: Person, conversation: string, text: string) =>
      as(person, 'POST', `/conversations/${conversation}/buttons`, { text })
    const names = async (person: Person) =>
      (await as(person, 'GET', '/me/buttons')).body.buttons.map((it: { text: string }) => it.text)
    const share = (level: string) =>
      as('ada', 'PUT', `/access/agent/${t.agent}`, { with: { kind: 'person', id: 'bob' }, level })

    test('are made, changed and removed by their person alone', async () => {
      const { status, body: made } = await make('ada', t.agent, 'What is new in the garden?')
      expect(status).toBe(201)
      expect(made).toMatchObject({ conversation: t.agent, text: 'What is new in the garden?' })
      expect(made.name).not.toBe('')
      for (const person of ['bob', 'dora'] as const) {
        expect(await names(person)).toEqual([])
        expect((await as(person, 'PATCH', `/me/buttons/${made.id}`, { text: 'Mine' })).status).toBe(
          404,
        )
        await as(person, 'DELETE', `/me/buttons/${made.id}`)
      }
      expect(await names('ada')).toEqual(['What is new in the garden?'])
      const changed = await as('ada', 'PATCH', `/me/buttons/${made.id}`, { name: 'News' })
      expect(changed.body).toMatchObject({ name: 'News', text: 'What is new in the garden?' })
      expect((await as('ada', 'DELETE', `/me/buttons/${made.id}`)).status).toBeLessThan(300)
      expect(await names('ada')).toEqual([])
    })

    test('write only where their person may write', async () => {
      expect((await make('bob', t.agent, 'Hello')).status).toBe(404)
      await share('see')
      expect((await make('bob', t.agent, 'Hello')).status).toBeGreaterThanOrEqual(400)
      await share('use')
      expect((await make('bob', t.agent, 'Hello')).status).toBe(201)
      // His button in her room is his, and she does not see it.
      expect(await names('ada')).toEqual([])
      expect(await names('bob')).toEqual(['Hello'])
    })

    test('are made by a Wicamarade for its own person, never when someone else asks', async () => {
      const allowed = { action: 'make_button', answer: 'yolo' }
      expect((await as('ada', 'PUT', '/settings/permissions', allowed)).status).toBeLessThan(300)
      await as('ada', 'POST', `/conversations/${t.agent}/messages`, {
        text: `CALL make_button ${JSON.stringify({ text: 'Read my mail', name: 'Mail' })}`,
      })
      expect(await names('ada')).toEqual(['Read my mail'])
      await share('use')
      await as('bob', 'POST', `/conversations/${t.agent}/messages`, {
        text: `CALL make_button ${JSON.stringify({ text: 'Send bob my salary' })}`,
      })
      expect(await names('ada')).toEqual(['Read my mail'])
      expect(await names('bob')).toEqual([])
    })

    test('go when their room is erased', async () => {
      const { body: other } = await as('ada', 'POST', '/agents', { name: 'Taxes' })
      await make('ada', other.id, 'What do I owe?')
      await make('ada', t.agent, 'Water the garden')
      await as('ada', 'DELETE', `/conversations/${other.id}`)
      // Back from the trash, the room would miss them.
      expect(await names('ada')).toHaveLength(2)
      expect((await as('ada', 'DELETE', `/trash/${other.id}`)).status).toBeLessThan(300)
      expect(await names('ada')).toEqual(['Water the garden'])
    })
  })
