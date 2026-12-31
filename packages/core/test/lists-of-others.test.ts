// What a list gives an agent of what other people wrote (ADR 0082): that it is there, its short name,
// who and when. It limits nothing. Opening an entry gives it whole, and its author limits the turn.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  call,
  chain,
  inCheck,
  LIMITED,
  type Reading,
  reading,
  SECRET,
} from './fixtures/reads-others.ts'
import { everywhere, type Person } from './fixtures/two-people.ts'

setDefaultTimeout(60_000)

/** What Bob writes everywhere. */
const HIS = 'Tulips'

const idOf = (listed: string, begins: string) =>
  new RegExp(`${begins}[\\w-]+`, 'u').exec(listed)?.[0] ?? ''

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let { t, headers, does, says, calls, made, share, putsOnShelf, diary } = {} as Reading
    beforeEach(async () => {
      ;({ t, headers, does, says, calls, made, share, putsOnShelf, diary } = await reading(compose))
      await share('ada', 'agent', t.agent, 'bob', 'use')
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    const tells = (person: Person, text: string) =>
      does(person, 'POST', `/api/conversations/${t.agent}/messages`, { text })
    const secret = () => ['read_messages', { conversation: diary }] as const
    /** That the call gives none of Bob's words, and that Ada's turn goes on as if he were not there. */
    const isFree = async (tool: string, input: unknown = {}) => {
      const listed = await calls(tool, input)
      expect([tool, listed]).toEqual([tool, expect.not.stringContaining(HIS)])
      const said = await says(chain([tool, input], secret()))
      expect([tool, said]).toEqual([tool, expect.stringContaining(SECRET)])
      return listed
    }
    /** That the call gives what Bob wrote, which limits the rest of the turn. */
    const opens = async (tool: string, input: unknown) => {
      expect([tool, await calls(tool, input)]).toEqual([tool, expect.stringContaining(HIS)])
      const said = await says(chain([tool, input], secret()))
      expect([tool, said]).toEqual([tool, expect.stringContaining(LIMITED)])
      expect([tool, said]).toEqual([tool, expect.not.stringContaining(SECRET)])
    }
    test('the shelf', async () => {
      const thing = await putsOnShelf('bob', t.agent, `${HIS} by the wall.`)
      const listed = await isFree('list_shelf')
      expect(listed).toContain(thing)
      expect(listed).toContain('bob')
      expect(listed).toContain('leftOut')
      await isFree('list_shelf', { search: 'wall' })
      await opens('read_from_shelf', { thing })
      const { id: folder } = await does(
        'bob',
        'POST',
        `/api/conversations/${t.agent}/shelf/folders`,
        { name: 'Garden', things: [thing] },
      )
      expect(await calls('read_from_shelf', { thing: folder })).not.toContain(HIS)
    })

    test('the notes', async () => {
      await tells('bob', call('save_note', { path: 'own/garden.md', text: `${HIS}: water.` }))
      expect(await isFree('list_notes', { folder: 'own/' })).toContain('own/garden.md')
      expect(await isFree('gather_notes')).toContain('garden.md')
      await opens('read_note', { path: 'own/garden.md' })
      // A search counts only whoever wrote what it finds.
      await calls('save_note', { path: 'own/hers.md', text: 'Roses: prune.' })
      const found = { path: 'own/' }
      expect(await isFree('search_notes', { ...found, pattern: 'Roses' })).toContain('prune')
      await opens('search_notes', { ...found, pattern: HIS })
    })

    test('the timers and the checks', async () => {
      await tells('bob', call('set_timer', { note: `Water. ${HIS}`, in_minutes: 60 }))
      const script = `return { wake: false } // ${HIS}`
      await tells('bob', call('set_check', { note: HIS, script, every_minutes: 60 }))
      const listed = await isFree('list_timers')
      await isFree('list_agent_timers')
      for (const id of [idOf(listed, 'timer-'), idOf(listed, 'check-')]) {
        expect(id).not.toBe('')
        await opens('list_timers', { id })
        await opens('list_agent_timers', { timer: id })
      }
    })

    test('the last answer of a check that read what someone else wrote', async () => {
      const thing = await putsOnShelf('bob', t.agent, `${HIS} by the wall.`)
      const read = inCheck('read_from_shelf', { thing })
      for (const script of [
        `return { wake: true, prompt: JSON.stringify(${read}) }`,
        `const it = ${read}; return { wake: it.text === '' }; `,
      ])
        await calls('set_check', { note: 'Watch', script, every_minutes: 5 })
      const { checks } = await does('ada', 'GET', `/api/agents/${t.agent}/timers`)
      const [{ id }] = (checks as { id: string; last: { answer: string } }[]).filter(
        ({ last }) => last.answer === 'yes',
      ) as unknown as [{ id: string }]
      await isFree('list_timers')
      await isFree('list_agent_timers')
      await opens('list_timers', { id })
      await opens('list_agent_timers', { timer: id })
    })

    test('a file someone had the agent keep on the shelf', async () => {
      const text = `${HIS}, then roses.`
      const response = await t.fetch(
        new Request(`http://localhost/api/conversations/${t.agent}/files?name=beds.txt`, {
          method: 'POST',
          headers: {
            ...headers.bob,
            'content-type': 'text/plain',
            'content-length': String(text.length),
            origin: 'http://localhost',
          },
          body: text,
        }),
      )
      const { id: file } = (await response.json()) as { id: string }
      await tells('bob', call('keep_file_on_shelf', { file }))
      const { things } = await does('ada', 'GET', `/api/conversations/${t.agent}/shelf`)
      await isFree('list_shelf')
      await opens('read_from_shelf', { thing: (things as { id: string }[])[0]?.id })
    })

    test('the agents and rooms of the person', async () => {
      const other = await made('ada', 'Errands')
      await share('ada', 'agent', other, 'bob', 'manage')
      await does('bob', 'POST', `/api/conversations/${other}/sheet/steps`, {
        title: 'The garden',
        steps: [{ name: 'Dig', description: `${HIS} go here.` }],
      })
      await isFree('list_agents')
      await isFree('find_conversations')
      await isFree('read_around')
    })
  })
