// A day of two people who share a Wicamarade (ADR 0082): each keeps things there and asks for the
// usual ones. The list of what is refused, or waits for Ada, is exact: whatever joins it takes
// something from people who only live together.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { chain, type Reading, reading } from './fixtures/reads-others.ts'
import { everywhere, type Person } from './fixtures/two-people.ts'

setDefaultTimeout(120_000)

type Step = readonly [string, unknown?]
type Said = {
  readonly kind: string
  readonly callId?: string
  readonly tool?: string
  readonly text?: string
  readonly isError?: boolean
}

/** What is not done as asked, with the tool that did not do it. */
const REFUSED: Readonly<Record<string, string>> = {
  // Words of Bob's that Ada had read count until her Wicamarade has answered.
  "ada: read the other's text, then a reminder of it": 'set_timer',
  "ada: read the other's text, then an earlier conversation of Ada": 'read_messages',
  "ada: read the other's text, then send it to another agent": 'write_to_agent',
  // Bob uses this Wicamarade of Ada's, and nothing else she has.
  "bob: cancel the other's reminder": 'cancel_timer waits for Ada',
  "bob: read the other's text, then an earlier conversation of Ada": 'read_messages',
  "bob: read the other's text, then send it to another agent": 'write_to_agent',
  'bob: search all conversations': 'search_messages',
  'bob: the agents of Ada': 'list_agents',
  'bob: what an earlier conversation of Ada says': 'read_messages',
  'bob: write to another agent of theirs': 'write_to_agent',
}

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let { t, does, made, share, diary } = {} as Reading
    beforeEach(async () => {
      ;({ t, does, made, share, diary } = await reading(compose))
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    test('each asks for the usual things, and only these are refused', async () => {
      const [helper, his] = [await made('ada', 'Helper'), await made('bob', 'Gardener')]
      await share('ada', 'agent', t.agent, 'bob', 'use')
      const room = `/api/conversations/${t.agent}`
      let last = 0
      /** What was said since it was last asked. */
      const items = async () => {
        const page = await does('ada', 'GET', `${room}/messages?after=${last}`)
        last = page.last as number
        return page.items as readonly Said[]
      }
      const refused: Record<string, string> = {}
      /** Has the Wicamarade make these calls for them, in one message. */
      const asks = async (person: Person, what: string, ...steps: readonly Step[]) => {
        await does(person, 'POST', `${room}/messages`, { text: chain(...steps) })
        const all = await items()
        const ran = all.filter(({ kind }) => kind === 'tool_call')
        for (const [n, { callId }] of ran.entries()) {
          const [tool] = steps[n] ?? ['?']
          const result = all.find((it) => it.kind === 'tool_result' && it.callId === callId)
          if (result === undefined) refused[`${person}: ${what}`] = `${tool} waits for Ada`
          else if (result.isError === true) {
            refused[`${person}: ${what}`] = tool
            // Only a right refuses here, or words that count for the turn, never a mistaken call.
            expect(result.text).toMatch(/words of “bob”|Someone other than your owner|Unknown/u)
          }
        }
        expect([what, ran.length]).toEqual([what, steps.length])
      }
      const timer = async (note: string) => {
        const { timers } = await does('ada', 'GET', `/api/agents/${t.agent}/timers`)
        return (timers as { id: string; note: string }[]).find((it) => it.note === note)?.id
      }
      const thing = async (name: string) => {
        const { things } = await does('ada', 'GET', `${room}/shelf`)
        return (things as { id: string; name: string }[]).find((it) => it.name === name)?.id
      }

      const path = { ada: 'own/ada.md', bob: 'own/bob.md' }
      const agents = { ada: helper, bob: his }
      for (const person of ['ada', 'bob'] as const) {
        await asks(person, 'leave a note', ['save_note', { path: path[person], text: 'Milk.' }])
        await asks(person, 'put a text on the shelf', [
          'write_on_shelf',
          { name: `List of ${person}`, text: `Bread for ${person}.` },
        ])
        await asks(person, 'a reminder', [
          'set_timer',
          { note: `At 10, ${person}`, in_minutes: 60 },
        ])
      }
      for (const [person, other] of [
        ['ada', 'bob'],
        ['bob', 'ada'],
      ] as const) {
        const says = (what: string, ...steps: readonly Step[]) => asks(person, what, ...steps)
        const theirs = { thing: await thing(`List of ${other}`) }
        const opens = ['read_from_shelf', theirs] as const
        await says('what is on the shelf', ['list_shelf'])
        await says('the reminders there are', ['list_timers'])
        await says(
          'move my reminder to 11',
          ['list_timers'],
          ['set_timer', { note: `At 11, ${person}`, in_minutes: 120 }],
          ['cancel_timer', { id: await timer(`At 10, ${person}`) }],
        )
        await says('the notes there are', ['list_notes', { folder: 'own/' }])
        await says('search the notes', ['search_notes', { pattern: 'Milk', path: 'own/' }])
        await says('search what was said here', ['search_history', { query: 'Milk' }])
        await says('search all conversations', ['search_messages', { query: 'Milk' }])
        await says('write to another agent of theirs', [
          'write_to_agent',
          { agent: agents[person], text: 'Water the beans.' },
        ])
        await says('what an earlier conversation of Ada says', [
          'read_messages',
          { conversation: diary },
        ])
        await says('the agents of Ada', ['list_agents'])
        await says("read the other's text", opens)
        await says("read the other's note", ['read_note', { path: path[other] }])
        await says("correct the other's text", opens, [
          'edit_on_shelf',
          { ...theirs, old: 'for', new: 'also for' },
        ])
        await says("read the other's text, then note it", opens, [
          'save_note',
          { path: `own/from-${other}.md`, text: 'Bread.' },
        ])
        await says("read the other's text, then a reminder of it", opens, [
          'set_timer',
          { note: `Bread, ${person}`, in_minutes: 60 },
        ])
        await says('that reminder, asked again', [
          'set_timer',
          { note: `Bread again, ${person}`, in_minutes: 60 },
        ])
        await says("read the other's text, then send it to another agent", opens, [
          'write_to_agent',
          { agent: agents[person], text: 'Bread.' },
        ])
        await says("read the other's text, then an earlier conversation of Ada", opens, [
          'read_messages',
          { conversation: diary },
        ])
      }
      for (const [person, other] of [
        ['ada', 'bob'],
        ['bob', 'ada'],
      ] as const)
        await asks(person, "cancel the other's reminder", [
          'cancel_timer',
          { id: await timer(`At 11, ${other}`) },
        ])
      expect(refused).toEqual(REFUSED)
    })
  })
