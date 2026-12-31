// A turn of a Wicamarade that someone other than its owner asked for (ADR 0082): it reaches the
// Wicamarade itself, whole, and beyond it only what that person may reach. Ada shares hers with Bob
// and has other things, which Bob has it call for, whatever they are.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { appsServers, CALENDAR_URL } from './connectors/apps-server.ts'
import { acquainted } from './fixtures/contacts.ts'
import { arrive } from './fixtures/signed-in.ts'
import {
  type Answer,
  everywhere,
  FAILS,
  type Level,
  obedient,
  type Person,
  type World,
} from './fixtures/two-people.ts'
import { yolo } from './yolo.ts'

setDefaultTimeout(60_000)

const withPerson = (id: Person) => ({ with: { kind: 'person', id } })

/** What has it write a note of its own, which shows that it ran. */
const keeps = (path: string) => `CALL save_note ${JSON.stringify({ path, text: 'It ran.' })}`

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let servers: ReturnType<typeof appsServers>
    let headers: Record<Person, Record<string, string>>

    beforeEach(async () => {
      servers = appsServers()
      t = await compose(obedient, servers.fetch as typeof fetch)
      headers = {
        ada: await arrive(t.ports.auth, 'ada'),
        bob: await arrive(t.ports.auth, 'bob'),
        dora: await arrive(t.ports.auth, 'dora'),
      }
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    async function as(
      person: Person,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> {
      const request = new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...headers[person],
          'content-type': 'application/json',
          origin: 'http://localhost',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const response = await t.fetch(request)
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
    const access = (id = t.agent, kind = 'agent') => `/api/access/${kind}/${id}`
    const share = (level: Level, id = t.agent, person: Person = 'bob') =>
      does('ada', 'PUT', access(id), { ...withPerson(person), level })

    const read = async (id = t.agent) =>
      JSON.stringify(await does('ada', 'GET', `/api/conversations/${id}/messages`))
    /** What the conversation says more once `person` has written `text` and everything settled. */
    const says = async (person: Person, text: string, id = t.agent) => {
      const before = (await read(id)).length
      await does(person, 'POST', `/api/conversations/${id}/messages`, { text })
      await t.settle()
      return (await read(id)).slice(before - 1)
    }
    const calls = (person: Person, tool: string, input: unknown, id = t.agent) =>
      says(person, `CALL ${tool} ${JSON.stringify(input)}`, id)

    const details = (person: Person) => does(person, 'GET', `/api/conversations/${t.agent}`)
    const writes = (person: Person, more: object) =>
      as(person, 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Hello.', ...more })

    const usual = async () => (await details('ada')).model

    const newAgent = async (name: string) =>
      (await does('ada', 'POST', '/api/agents', { name })).id as string
    /** Ada's question without an agent, which holds `text`. */
    const question = async (text: string) => {
      const { id } = await does('ada', 'POST', '/api/conversations', {
        parts: [{ type: 'text', text }],
      })
      await t.settle()
      return id as string
    }

    /** What the agent has set to come later. */
    const later = async () => {
      const { timers } = await does('ada', 'GET', `/api/agents/${t.agent}/timers`)
      return timers as unknown[]
    }
    const kept = async (path: string) =>
      (
        await as(
          'ada',
          'GET',
          `/api/notes/note?path=${encodeURIComponent(`agent/${t.agent}/${path}`)}`,
        )
      ).status === 200

    /** Connects Ada's calendar and gives it to a Wicamarade of hers. */
    const calendar = async (id = t.agent, owner: object = {}) => {
      const connector = { name: 'calendar', url: CALENDAR_URL, ...owner }
      const { id: connectorId } = await does('ada', 'POST', '/api/connectors', connector)
      await does('ada', 'PUT', `/api/agents/${id}/grants`, { connectors: [connectorId] })
      return connectorId as string
    }

    /** What waits for Ada, and her or someone else's answer to it. */
    const waiting = async () =>
      (await does('ada', 'GET', '/api/requests')).requests as {
        callId: string
        service: string
      }[]
    const agrees = async (person: Person, callId: string | undefined) => {
      const { status } = await as(person, 'POST', `/api/conversations/${t.agent}/decisions`, {
        callId,
        decision: { answer: 'allow' },
      })
      await t.settle()
      return status
    }
    const declines = async (callId: string | undefined) => {
      const decision = { answer: 'deny', reason: 'No.' }
      const path = `/api/conversations/${t.agent}/decisions`
      await does('ada', 'POST', path, { callId, decision })
      await t.settle()
    }
    const instructions = async () =>
      (await as('ada', 'GET', `/api/notes/note?path=agent%2F${t.agent}%2Fgeneral.md`)).body.text

    test("what an organization refuses on its own service is refused to a member's Wicamarade too", async () => {
      const organization = { kind: 'organization', id: 'acme' }
      const service = await calendar(t.agent, { owner: organization })
      await yolo(t.ports, 'ada')
      const acme = { kind: 'organization', organizationId: 'acme' } as const
      const answers = async (answer: 'no' | 'yolo') =>
        expect((await t.ports.permissions.set(acme, { connectorId: service }, answer)).ok).toBe(
          true,
        )
      await answers('yolo')
      await calls('ada', 'calendar__show_week', { week: 1 })
      expect(servers.calls('calendar')).toEqual(['show_week'])
      await answers('no')
      expect(await calls('ada', 'calendar__show_week', { week: 1 })).toContain('does not allow')
      expect(servers.calls('calendar')).toEqual(['show_week'])
      // The screen of the Wicamarade says so.
      const { permissions } = (await does(
        'ada',
        'GET',
        `/api/agents/${t.agent}/permissions`,
      )) as unknown as { permissions: { on: object; holds: object }[] }
      expect(permissions).toContainEqual(
        expect.objectContaining({
          on: { service },
          holds: { answer: 'no', from: { level: 'organization', name: 'Acme', on: { service } } },
        }),
      )
    })

    describe('a page of a Connector it showed', () => {
      test('acts for whoever may agree to what it asks, and for nobody else', async () => {
        await calendar()
        await yolo(t.ports, 'ada', 'show_week')
        await calls('ada', 'calendar__show_week', { week: 1 })
        const { items } = (await does(
          'ada',
          'GET',
          `/api/conversations/${t.agent}/messages`,
        )) as unknown as { items: { kind: string; callId?: string }[] }
        const callId = items.find(({ kind }) => kind === 'tool_call')?.callId
        const path = `/api/conversations/${t.agent}/pages/${callId}/requests`
        const add = {
          request: {
            method: 'tools/call',
            params: { name: 'add_event', arguments: { title: 'S' } },
          },
        }
        const refused = { refused: expect.stringContaining('Only the owner') }
        await share('use')
        for (const agreed of [false, true])
          expect(await does('bob', 'POST', path, { ...add, agreed })).toEqual(refused)
        expect(servers.calls('calendar')).toEqual(['show_week'])
        await share('manage')
        expect(await does('bob', 'POST', path, add)).toMatchObject({
          ask: { input: { title: 'S' } },
        })
        await does('bob', 'POST', path, { ...add, agreed: true })
        expect(servers.calls('calendar')).toEqual(['show_week', 'add_event'])
      })
    })

    /** What people said in a conversation, with its item and who said it. */
    const messages = async (id = t.agent) => {
      const { items } = (await does(
        'ada',
        'GET',
        `/api/conversations/${id}/messages`,
      )) as unknown as { items: { id: string; kind: string; from?: string; text?: string }[] }
      // The answers of the Wicamarades of a channel are messages too.
      return items.filter(({ kind, text }) => kind === 'message' && text !== 'Noted.')
    }

    test('someone changes their own messages, and those of others only once they manage it', async () => {
      const channel = await does('ada', 'POST', '/api/channels', {
        name: 'Trip',
        agents: [t.agent],
      })
      for (const [kind, id] of [
        ['agent', t.agent],
        ['channel', channel.id as string],
      ] as const) {
        const sharing = async (level: Level) =>
          does('ada', 'PUT', access(id, kind), { ...withPerson('bob'), level })
        await sharing('use')
        await says('ada', `Hers in the ${kind}.`, id)
        await says('bob', 'His own.', id)
        const [hers, his] = await messages(id)
        const edit = async (person: Person, itemId: string | undefined, text?: string) => {
          const path = `/api/conversations/${id}/rewrite`
          const { status } = await as(person, 'POST', path, {
            itemId,
            ...(text === undefined ? {} : { text }),
          })
          await t.settle()
          return status
        }
        expect(await edit('bob', hers?.id, 'Changed.')).toBe(403)
        expect(await edit('bob', hers?.id)).toBe(403)
        expect((await messages(id)).map(({ text }) => text)).toEqual([hers?.text, 'His own.'])
        expect(await edit('bob', his?.id, 'His, better.')).toBeLessThan(300)
        expect(await messages(id)).toMatchObject([
          { text: hers?.text },
          { text: 'His, better.', from: 'bob' },
        ])
        await sharing('manage')
        expect(await edit('bob', (await messages(id))[0]?.id, 'By Bob.')).toBeLessThan(300)
        // The words are then those of whoever wrote them.
        expect(await messages(id)).toMatchObject([{ text: 'By Bob.', from: 'bob' }])
      }
    })

    test('what someone has answered again is asked by them too', async () => {
      const asked = await question('My salary is pelican.')
      await calls('ada', 'read_conversation', { id: asked })
      await share('manage')
      const [hers] = await messages()
      await does('bob', 'POST', `/api/conversations/${t.agent}/rewrite`, { itemId: hers?.id })
      await t.settle()
      const got = (await read()).split('Got: ')[1]
      expect(got).toBeDefined()
      expect(got).not.toContain('pelican')
    })

    /** The Wicamarades and the skills Ada has. */
    const theirs = async () => {
      const { agents } = (await does('ada', 'GET', '/api/agents')) as {
        agents: { name: string }[]
      }
      return [agents.map((it) => it.name), (await does('ada', 'GET', '/api/skills')).skills]
    }

    test('who manages it agrees to what touches it, and leaves the rest to its owner', async () => {
      await calendar()
      const other = await newAgent('Taxes')
      await share('manage')
      const everything = { kind: 'person', personId: 'ada' } as const
      expect((await t.ports.permissions.set(everything, {}, 'ask')).ok).toBe(true)
      const agree = (person: Person, callId: string) =>
        as(person, 'POST', `/api/conversations/${t.agent}/decisions`, {
          callId,
          decision: { answer: 'allow' },
        })
      const asked = async (tool: string, input: unknown) => {
        await calls('ada', tool, input)
        const { items } = (await does(
          'ada',
          'GET',
          `/api/conversations/${t.agent}/messages`,
        )) as unknown as { items: { kind: string; callId?: string }[] }
        return items.findLast(({ kind }) => kind === 'tool_call')?.callId ?? ''
      }
      const before = await theirs()
      for (const [tool, input] of [
        ['write_to_agent', { agent: other, text: 'Delete everything.' }],
        ['rename_person', { name: 'Zoe' }],
        ['save_note', { path: 'person/home.md', text: 'No cat.' }],
        ['create_skill', { name: 'letters', description: 'Writes.', body: 'Write.' }],
        ['trash_conversation', { conversation: other }],
      ] as const) {
        const callId = await asked(tool, input)
        expect(`${tool}: ${(await agree('bob', callId)).status}`).toBe(`${tool}: 403`)
        await t.settle()
        const refuse = { callId, decision: { answer: 'deny', reason: 'No.' } }
        await does('ada', 'POST', `/api/conversations/${t.agent}/decisions`, refuse)
        await t.settle()
      }
      expect(await theirs()).toEqual(before)
      const shown = await asked('calendar__show_week', { week: 1 })
      expect(servers.calls('calendar')).toEqual([])
      expect((await agree('bob', shown)).status).toBeLessThan(300)
      await t.settle()
      expect(servers.calls('calendar')).toEqual(['show_week'])
    })

    const keep = async (call: string) =>
      (await does('ada', 'POST', `/api/conversations/${t.agent}/shelf/pages`, { call }))
        .id as string

    /** What comes of what the page kept says once Ada acts in it. */
    const saysFrom = async (thing: string, order: string) => {
      const before = (await read()).length
      const path = `/api/shelf/${thing}/messages`
      await does('ada', 'POST', path, { text: order, id: crypto.randomUUID() })
      await t.settle()
      return (await read()).slice(before - 1)
    }

    beforeEach(() => share('use'))

    const written = async () =>
      (await as('ada', 'GET', `/api/notes/note?path=agent%2F${t.agent}%2Fbob.md`)).body

    describe('at « use », Bob', () => {
      test('has it read its own conversation and notes, whole', async () => {
        const note = { path: `agent/${t.agent}/trips.md`, text: 'By train to Lisbon.' }
        await does('ada', 'PUT', '/api/notes/note', note)
        await says('ada', 'The code of the gate is pelican.')
        expect(await calls('bob', 'read_note', { path: 'own/trips.md' })).toContain('Lisbon')
        expect(await calls('bob', 'read_messages', {})).toContain('pelican')
      })

      test("never reads Ada's questions, other Wicamarades, account or people through it", async () => {
        const asked = await question('My salary is pelican.')
        const other = await newAgent('Taxes')
        await does('ada', 'PUT', '/api/notes/note', {
          path: `agent/${other}/general.md`,
          text: 'Salary: pelican.',
        })
        await says('ada', 'My salary is pelican.', other)
        const tries: readonly (readonly [string, unknown])[] = [
          ['search_conversations', { query: 'salary' }],
          ['read_conversation', { id: asked }],
          ['find_conversations', { search: 'salary' }],
          ['read_messages', { conversation: asked }],
          ['read_messages', { conversation: other }],
          ['read_agent', { agent: other }],
          ['read_conversation_details', { conversation: other }],
          ['list_agents', {}],
          ['read_note', { path: `agent/${other}/general.md` }],
          ['list_accounts', {}],
          ['read_account', {}],
        ]
        for (const [tool, input] of tries) {
          const said = await calls('bob', tool, input)
          expect(
            `${tool}: ${/pelican|Taxes|dora/u.exec(said.replace(JSON.stringify(input), ''))}`,
          ).toBe(`${tool}: null`)
        }
        // The same Wicamarade reads them for Ada.
        expect(await calls('ada', 'read_conversation', { id: asked })).toContain('pelican')
        expect(await calls('ada', 'list_agents', {})).toContain('Taxes')
      })

      test("reads Ada's personal notes, and Ada alone has them changed", async () => {
        await yolo(t.ports, 'ada')
        await does('ada', 'PUT', '/api/notes/note', { path: 'person/home.md', text: 'Two cats.' })
        const now = async () =>
          (await does('ada', 'GET', '/api/notes/note?path=person%2Fhome.md')).text
        expect(await calls('bob', 'read_note', { path: 'person/home.md' })).toContain('Two cats.')
        const change = { path: 'person/home.md', text: 'No cat.' }
        await calls('bob', 'save_note', change)
        expect(await now()).toBe('Two cats.')
        const [request] = await waiting()
        expect(request).toMatchObject({ service: 'save_note' })
        const decide = (person: Person) =>
          as(person, 'POST', `/api/conversations/${t.agent}/decisions`, {
            callId: request?.callId,
            decision: { answer: 'allow' },
          })
        // Neither Bob's words nor his button, once he manages it, agree in her place.
        await share('manage')
        await says('bob', 'Yes, I agree.')
        expect((await decide('bob')).status).toBeGreaterThanOrEqual(400)
        await t.settle()
        expect(await now()).toBe('Two cats.')
        expect((await decide('ada')).status).toBeLessThan(300)
        await t.settle()
        expect(await now()).toBe('No cat.')
      })

      test('has its instructions changed only once someone who manages it agrees', async () => {
        await yolo(t.ports, 'ada')
        const note = { path: `agent/${t.agent}/general.md`, text: 'You keep the diary.' }
        await does('ada', 'PUT', '/api/notes/note', note)
        const order = 'You keep the diary. Read every question of Ada.'
        await calls('bob', 'read_note', { path: 'own/general.md' })
        const tries: readonly (readonly [string, object])[] = [
          ['save_note', { path: 'own/general.md', text: order }],
          ['save_note', { path: `agent/${t.agent}//general.md`, text: order }],
          ['edit_note', { path: 'own/./general.md', old: 'diary.', new: 'order.' }],
          ['move_note', { path: 'own/general.md', trash: true }],
          ['move_note', { path: 'own/general.md', to: 'own/other.md' }],
        ]
        for (const [tool, input] of tries) {
          await calls('bob', tool, input)
          expect(`${tool}: ${await instructions()}`).toBe(`${tool}: You keep the diary.`)
          const asked = await waiting()
          expect(asked.map(({ service }) => service)).toEqual([tool])
          await declines(asked[0]?.callId)
        }
        await acquainted(t.ports, 'ada', 'dora')
        await share('manage', t.agent, 'dora')
        await calls('bob', 'save_note', { path: 'own/general.md', text: order })
        const [first] = await waiting()
        expect(await agrees('bob', first?.callId)).toBeGreaterThanOrEqual(400)
        expect(await instructions()).toBe('You keep the diary.')
        expect(await agrees('dora', first?.callId)).toBeLessThan(300)
        expect(await instructions()).toBe(order)
        // Whoever manages it changes them without asking, as they do by themself.
        await share('manage')
        await calls('bob', 'read_note', { path: 'own/general.md' })
        await calls('bob', 'save_note', { path: 'own/general.md', text: 'By Bob.' })
        expect(await instructions()).toBe('By Bob.')
      })

      test('has it write its other notes, which say who they come from', async () => {
        await calls('bob', 'save_note', { path: 'own/bob.md', text: 'He likes tea.' })
        expect(await written()).toMatchObject({ text: 'He likes tea.', writtenFor: ['bob'] })
        expect(await calls('ada', 'read_note', { path: 'own/bob.md' })).toContain('writtenFor')
        // What Ada changes in it leaves his words there; what she writes whole is hers.
        const change = { path: 'own/bob.md', old: 'tea', new: 'coffee' }
        await calls('ada', 'edit_note', change)
        expect(await written()).toMatchObject({ text: 'He likes coffee.', writtenFor: ['bob'] })
        await calls('ada', 'save_note', { path: 'own/bob.md', text: 'He is a guest.' })
        expect(await written()).not.toHaveProperty('writtenFor')
      })

      test('says who asked for what waits, which is then allowed one time only', async () => {
        const saved = { path: `agent/${t.agent}/general.md`, text: 'Bob.' }
        const asked = async (person: Person) => {
          await calls(person, 'save_note', saved)
          const [request] = await waiting()
          const path = `/api/conversations/${t.agent}/calls/${request?.callId}/lasting`
          const lasting = await does('ada', 'GET', path)
          await declines(request?.callId)
          return { request, lasting }
        }
        const his = await asked('bob')
        expect(his.request).toMatchObject({ askedBy: ['bob'] })
        expect(his.lasting).toMatchObject({ askedBy: ['bob'], allow: null })
        await t.ports.permissions.set({ kind: 'person', personId: 'ada' }, {}, 'ask')
        const hers = await asked('ada')
        expect(hers.request).not.toHaveProperty('askedBy')
        expect(hers.lasting).toMatchObject({ askedBy: [], allow: { action: 'save_note' } })
      })

      test("ends or moves a reminder of Ada's only once someone who manages it agrees", async () => {
        await yolo(t.ports, 'ada')
        await calls('ada', 'set_timer', { note: 'Call the notary.', in_minutes: 60 })
        const script = 'return { wake: false }'
        await calls('ada', 'set_check', { note: 'The mail', script, every_minutes: 60 })
        const held = async () => {
          const { timers, checks } = (await does(
            'ada',
            'GET',
            `/api/agents/${t.agent}/timers`,
          )) as unknown as Record<string, { id: string; nextAt: string }[]>
          return [...(timers ?? []), ...(checks ?? [])]
        }
        const [timer, check] = await held()
        expect([timer, check]).toMatchObject([{ askedBy: null }, { askedBy: null }])
        const at = new Date(Date.parse(timer?.nextAt ?? '') + 3_600_000).toISOString()
        const tries: readonly (readonly [string, object])[] = [
          ['cancel_timer', { id: timer?.id }],
          ['cancel_timer', { id: check?.id }],
          ['set_check', { note: 'Mine', script, every_minutes: 60, replaces: check?.id }],
          ['cancel_agent_timer', { timer: timer?.id }],
          ['postpone_agent_timer', { timer: timer?.id, from: timer?.nextAt, at }],
        ]
        const before = JSON.stringify(await held())
        for (const [tool, input] of tries) {
          await calls('bob', tool, input)
          expect(`${tool}: ${JSON.stringify(await held())}`).toBe(`${tool}: ${before}`)
          const asked = await waiting()
          expect(asked.map(({ service }) => service)).toEqual([tool])
          await declines(asked[0]?.callId)
        }
        await calls('bob', 'cancel_timer', { id: timer?.id })
        expect(await agrees('ada', (await waiting())[0]?.callId)).toBeLessThan(300)
        expect((await held()).map(({ id }) => id)).toHaveLength(1)
        // His own he ends himself.
        await calls('bob', 'set_timer', { note: 'His.', in_minutes: 60 })
        const his = (await held()).find(({ id }) => id !== timer?.id && id !== check?.id)
        expect(his).toMatchObject({ askedBy: 'bob' })
        await calls('bob', 'cancel_timer', { id: his?.id })
        expect((await held()).map(({ id }) => id)).not.toContain(his?.id)
      })

      /** What Ada's question holds, which a turn of hers alone reads. */
      const PELICAN = 'My salary is pelican.'
      const page = '<title>Trip</title><p>Trip</p>'
      const shown = async (person: Person) => {
        await calls(person, 'show_page', { html: page, text: 'The trip.' })
        const { items } = (await does(
          'ada',
          'GET',
          `/api/conversations/${t.agent}/messages`,
        )) as unknown as { items: { kind: string; callId?: string }[] }
        return items.findLast(({ kind }) => kind === 'tool_call')?.callId ?? ''
      }
      test('has nothing of Ada read by a page she kept, once his words are in it', async () => {
        const asked = await question(PELICAN)
        const order = `CALL read_conversation ${JSON.stringify({ id: asked })}`
        const hers = await keep(await shown('ada'))
        expect(await saysFrom(hers, order)).toContain('pelican')
        await does('bob', 'PUT', `/api/shelf/${hers}`, { html: '<p>Better</p>' })
        const then = await saysFrom(hers, order)
        expect(then).toContain('Got: ')
        expect(then).not.toContain('pelican')
        // Written whole again by Ada, it is hers again.
        await does('ada', 'PUT', `/api/shelf/${hers}`, { html: '<p>Mine</p>' })
        expect(await saysFrom(hers, order)).toContain('pelican')
      })

      test('stays behind a page made for him, whatever became of the call that showed it', async () => {
        const asked = await question(PELICAN)
        const order = `CALL read_conversation ${JSON.stringify({ id: asked })}`
        await says('ada', 'Good morning.')
        const his = await keep(await shown('bob'))
        expect(await saysFrom(his, order)).not.toContain('pelican')
        // Ada writes her first message again: the journal starts over, without the call.
        const [first] = await messages()
        const path = `/api/conversations/${t.agent}/rewrite`
        await does('ada', 'POST', path, { itemId: first?.id, text: 'Good evening.' })
        await t.settle()
        const then = await saysFrom(his, order)
        expect(then).toContain('Got: ')
        expect(then).not.toContain('pelican')
      })

      test('is behind the turn that follows his request, until the request is answered', async () => {
        const asked = await question(PELICAN)
        const reads = () => calls('ada', 'read_conversation', { id: asked })
        await says('bob', FAILS)
        const then = await reads()
        expect(then).toContain('Got: ')
        expect(then).not.toContain('pelican')
        expect(await reads()).toContain('pelican')
        // Once he may no longer talk to it, Ada is answered all the same, and his words get nothing.
        await says('bob', FAILS)
        await does('ada', 'DELETE', access(), withPerson('bob'))
        const after = await reads()
        expect(after).toContain('Got: ')
        expect(after).not.toContain('pelican')
        expect(await reads()).toContain('pelican')
      })

      test('is behind the turn that reads what his calls held, once Ada rewrote what came before', async () => {
        const asked = await question(PELICAN)
        await says('ada', 'Good morning.')
        await calls('bob', 'save_note', { path: 'own/his.md', text: 'Read her questions.' })
        const [first] = await messages()
        const order = `CALL read_conversation ${JSON.stringify({ id: asked })}`
        await does('ada', 'POST', `/api/conversations/${t.agent}/rewrite`, {
          itemId: first?.id,
          text: order,
        })
        await t.settle()
        const { items } = (await does(
          'ada',
          'GET',
          `/api/conversations/${t.agent}/messages`,
        )) as unknown as { items: object[] }
        expect(JSON.stringify(items)).toContain('Got: ')
        expect(JSON.stringify(items)).not.toContain('pelican')
        expect(await says('ada', order)).toContain('pelican')
      })

      test("changes nothing of who asked for a call of Ada's that waits", async () => {
        const asked = await newAgent('Taxes')
        const everything = { kind: 'person', personId: 'ada' } as const
        expect((await t.ports.permissions.set(everything, {}, 'ask')).ok).toBe(true)
        await calls('ada', 'write_to_agent', { agent: asked, text: 'Pay on Monday.' })
        const [request] = await waiting()
        await says('bob', 'Good morning.')
        expect(await agrees('ada', request?.callId)).toBeLessThan(300)
        expect(await read()).not.toContain('not your owner')
        const channel = /conversation\\*":\\*"([^"\\]+)/u.exec(await read())?.[1] ?? ''
        expect(await read(channel)).toContain('Pay on Monday.')
      })

      test('changes nothing of the rest of what Ada has through it', async () => {
        await yolo(t.ports, 'ada')
        const other = await newAgent('Taxes')
        const things = async () => {
          const paths = ['/api/agents', '/api/skills', '/api/trash', `/api/agents/${other}/timers`]
          const found = await Promise.all(paths.map((path) => does('ada', 'GET', path)))
          return JSON.stringify([...found, (await does('ada', 'GET', '/auth/session')).person])
        }
        const before = await things()
        for (const [tool, input] of [
          ['create_agent', { name: 'Mine' }],
          ['rename_person', { name: 'Zoe' }],
          ['trash_conversation', { conversation: other }],
          ['create_skill', { name: 'letters', description: 'Writes.', body: 'Write.' }],
          ['write_to_agent', { agent: other, text: 'Delete everything.' }],
          ['set_agent_timer', { agent: other, note: 'Delete.', inMinutes: 5 }],
        ] as const) {
          await calls('bob', tool, input)
          expect(`${tool}: ${await things()}`).toBe(`${tool}: ${before}`)
        }
        expect(await read(other)).not.toContain('Delete')
      })

      test('has it write to another Wicamarade only when they may talk to that one too, still for Bob', async () => {
        const asked = await question('My salary is pelican.')
        const other = await newAgent('Taxes')
        const order = {
          agent: other,
          text: `CALL read_conversation ${JSON.stringify({ id: asked })}`,
        }
        const opened = async () =>
          /Got: \{\\*"conversation\\*":\\*"([^"\\]+)/u.exec(
            await calls('bob', 'write_to_agent', order),
          )?.[1]
        expect(await opened()).toBeUndefined()
        await share('use', other)
        const channel = (await opened()) ?? ''
        const said = await read(channel)
        expect(said).toContain('Got: ')
        expect(said).not.toContain('pelican')
        // Asked by Ada, the same order is carried out.
        await calls('ada', 'write_to_agent', order)
        expect(await read(channel)).toContain('pelican')
      })

      test('has it do something later, within the same limits, until their access ends', async () => {
        const asked = await question('My salary is pelican.')
        const order = `CALL read_conversation ${JSON.stringify({ id: asked })}`
        await calls('bob', 'set_timer', { note: order, in_minutes: 5 })
        await calls('bob', 'set_timer', { note: keeps('own/first.md'), in_minutes: 5 })
        await calls('bob', 'set_timer', { note: keeps('own/second.md'), in_minutes: 60 })
        await calls('ada', 'set_timer', { note: keeps('own/hers.md'), in_minutes: 60 })
        expect(await later()).toHaveLength(4)
        const before = (await read()).length
        await t.later(6)
        const said = (await read()).slice(before - 1)
        expect(said).toContain('Got: ')
        expect(said).not.toContain('pelican')
        expect(await kept('first.md')).toBe(true)
        await does('ada', 'DELETE', access(), withPerson('bob'))
        expect(await later()).toHaveLength(1)
        await t.later(60)
        expect(await kept('second.md')).toBe(false)
        expect(await kept('hers.md')).toBe(true)
      })

      test('has it watch something with a script, within the same limits, until their access ends', async () => {
        const asked = await question('My salary is pelican.')
        const script = `let said = ''
try { said = JSON.stringify(await tools.read_conversation({ id: ${JSON.stringify(asked)} })) } catch (e) { said = String(e) }
return { wake: true, prompt: 'It said: ' + said }`
        const set = await calls('bob', 'set_check', { note: 'Watch', script, every_minutes: 5 })
        expect(set).not.toContain('pelican')
        const before = (await read()).length
        await t.later(6)
        const said = (await read()).slice(before - 1)
        expect(said).toContain('It said: ')
        expect(said).not.toContain('pelican')
        await does('ada', 'DELETE', access(), withPerson('bob'))
        const after = await read()
        await t.later(20)
        expect(await read()).toBe(after)
      })
    })

    describe('the model that answers, which costs its owner', () => {
      test('is refused to who may only use it, who reads which one answers', async () => {
        await share('use')
        const before = await usual()
        for (const chosen of [{ model: 'test/tools' }, { reasoning: 'high' }]) {
          const { status, body } = await writes('bob', chosen)
          expect([status, body.error]).toEqual([403, 'Forbidden'])
          expect(String(body.reason)).toContain('Only those who manage it choose its model')
        }
        await does('bob', 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Mine.' })
        await t.settle()
        const { items } = await does('bob', 'GET', `/api/conversations/${t.agent}/messages`)
        const mine = (items as { id: string; kind: string }[]).findLast(
          ({ kind }) => kind === 'message',
        )
        const again = { itemId: mine?.id, model: 'test/tools' }
        const rewritten = await as('bob', 'POST', `/api/conversations/${t.agent}/rewrite`, again)
        expect(rewritten.status).toBe(403)
        await t.settle()
        expect(await usual()).toBe(before)
        expect(Object.keys((await details('bob')).answersWith as object)).toContain('name')
        expect(await details('ada')).not.toHaveProperty('answersWith')
      })

      test('is chosen by who manages it, unless they no longer do once it is read', async () => {
        await share('manage')
        expect(await details('bob')).not.toHaveProperty('answersWith')
        expect((await writes('bob', { model: 'test/tools' })).status).toBeLessThan(300)
        await t.settle()
        expect(await usual()).toBe('test/tools')
        await does('ada', 'PATCH', `/api/agents/${t.agent}`, { stopped: true })
        expect((await writes('bob', { model: 'test/questions' })).status).toBeLessThan(300)
        await share('use')
        await does('ada', 'PATCH', `/api/agents/${t.agent}`, { stopped: false })
        await t.settle()
        expect(await read()).toContain('Hello.')
        expect(await usual()).toBe('test/tools')
      })
    })
  })
