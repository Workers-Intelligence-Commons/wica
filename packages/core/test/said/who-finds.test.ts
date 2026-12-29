// The search in what was said (ADR 0099), by the API a browser uses: it finds what the person may
// read, and gives nobody else a word of it, on one server and with each person's agents apart.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { acquainted } from '../fixtures/contacts.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { everywhere, obedient, type Person, type World } from '../fixtures/two-people.ts'

setDefaultTimeout(60_000)

type Found = { readonly conversation: string; readonly message: string; readonly text: string }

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
    const says = (person: Person, text: string, id = t.agent) =>
      as(person, 'POST', `/conversations/${id}/messages`, { text })
    const finds = async (person: Person, query: string, id?: string): Promise<Found[]> => {
      const place = id === undefined ? '' : `/conversations/${id}`
      const { body } = await as(person, 'GET', `${place}/found?query=${encodeURIComponent(query)}`)
      return body.messages ?? []
    }
    const share = (level: string) =>
      as('ada', 'PUT', `/access/agent/${t.agent}`, { with: { kind: 'person', id: 'bob' }, level })

    test('finds a message the person wrote or received, in every conversation of theirs', async () => {
      await says('ada', 'Le numéro du plombier est au garage')
      const { body: question } = await as('ada', 'POST', '/conversations', {
        parts: [{ type: 'text', text: 'Which plombier is open on Sunday?' }],
      })
      expect((await finds('ada', 'PLOMBIER')).map((it) => it.conversation)).toEqual([
        question.id,
        t.agent,
      ])
      const [found, ...others] = await finds('ada', 'numero garage')
      expect(others).toEqual([])
      expect(found).toMatchObject({ conversation: t.agent, by: 'person', sender: null })
      const { body } = await as('ada', 'GET', `/conversations/${t.agent}/messages`)
      expect(
        JSON.stringify(body.items.find((it: { id: string }) => it.id === found?.message)),
      ).toContain('plombier')
      // The answers are found too, once they are there.
      expect((await finds('ada', 'noted'))[0]).toMatchObject({ by: 'answer' })
      expect(await finds('ada', 'plombier garage', question.id)).toEqual([])
    })

    test('gives nothing of a conversation to someone who may not read it', async () => {
      await says('ada', 'My salary is pelican')
      for (const person of ['bob', 'dora'] as const) {
        expect(await finds(person, 'pelican')).toEqual([])
        const { status, body } = await as(
          person,
          'GET',
          `/conversations/${t.agent}/found?query=pelican`,
        )
        expect({ person, status, body: JSON.stringify(body).includes('salary') }).toEqual({
          person,
          status: 404,
          body: false,
        })
      }
    })

    test('finds in what is shared for as long as it is shared', async () => {
      await says('ada', 'The gate opens with pelican')
      await share('see')
      expect(await finds('bob', 'pelican', t.agent)).toHaveLength(1)
      // What he wrote there says that it is from him.
      await share('use')
      await says('bob', 'Thank you for the heron')
      expect((await finds('ada', 'heron'))[0]).toMatchObject({ by: 'person', sender: 'bob' })
      expect(await finds('dora', 'heron', t.agent)).toEqual([])
      await as('ada', 'DELETE', `/access/agent/${t.agent}`, { with: { kind: 'person', id: 'bob' } })
      expect(await finds('bob', 'pelican', t.agent)).toEqual([])
    })

    test('never lets a Wicamarade find what it may not read, whoever asks', async () => {
      const { body: other } = await as('ada', 'POST', '/agents', { name: 'Taxes' })
      await says('ada', 'My salary is pelican', other.id)
      await share('use')
      const replies = async (person: Person, input: object) => {
        await says(person, `CALL search_messages ${JSON.stringify(input)}`)
        const { body } = await as('ada', 'GET', `/conversations/${t.agent}/messages`)
        return JSON.stringify(body.items.slice(-2))
      }
      for (const person of ['ada', 'bob'] as const) {
        expect(await replies(person, { query: 'salary' })).not.toContain('is pelican')
        expect(await replies(person, { query: 'salary', conversation: other.id })).not.toContain(
          'is pelican',
        )
      }
      await says('ada', 'The boat is called heron')
      expect(await replies('ada', { query: 'boat called' })).toContain('is called heron')
    })

    test('finds neither what an edit replaced, nor what is in the trash or erased', async () => {
      await says('ada', 'The first word is pelican')
      const [before] = await finds('ada', 'pelican')
      await as('ada', 'POST', `/conversations/${t.agent}/rewrite`, {
        itemId: before?.message,
        parts: [{ type: 'text', text: 'The first word is heron' }],
      })
      expect(await finds('ada', 'pelican')).toEqual([])
      expect(await finds('ada', 'heron')).toHaveLength(1)
      expect((await as('ada', 'DELETE', `/conversations/${t.agent}`)).status).toBeLessThan(300)
      expect(await finds('ada', 'heron')).toEqual([])
      expect((await as('ada', 'DELETE', `/trash/${t.agent}`)).status).toBeLessThan(300)
      expect(await finds('ada', 'heron')).toEqual([])
    })

    test('refuses a search without words', async () => {
      expect((await as('ada', 'GET', '/found?query=%20')).status).toBe(400)
      expect((await as('ada', 'GET', '/found')).status).toBe(400)
    })
  })
