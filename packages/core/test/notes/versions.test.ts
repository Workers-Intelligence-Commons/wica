// ADR 0058 and ADR 0061 together: an agent changes a note only once it read it in the version of the
// conversation it is in, and reads and changes notes in every version its person makes or goes
// back to. By the routes the interface calls, on every way to hold a Wica.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { arrive } from '../fixtures/signed-in.ts'
import { everywhere, obedient, type World } from '../fixtures/two-people.ts'

setDefaultTimeout(60_000)

const READ_FIRST = 'Read this note in this conversation before you change it.'
const call = (tool: string, input: object) => `CALL ${tool} ${JSON.stringify(input)}`
const readNote = call('read_note', { path: 'own/plan.md' })
const edit = (from: string, to: string) =>
  call('edit_note', { path: 'own/plan.md', old: from, new: to })

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<string, string>
    beforeEach(async () => {
      t = await compose(obedient)
      headers = {
        ...(await arrive(t.ports.auth, 'ada')),
        'content-type': 'application/json',
        origin: 'http://localhost',
      }
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    const does = async (method: string, path: string, body?: unknown) => {
      const answer = await t.fetch(
        new Request(`http://localhost/api${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const said = await answer.text()
      expect(`${method} ${path} ${answer.status < 300 ? 'done' : said}`).toBe(
        `${method} ${path} done`,
      )
      return (said === '' ? {} : JSON.parse(said)) as Record<string, unknown>
    }
    const at = () => `/conversations/${t.agent}`
    type Shown = { readonly id: string; readonly kind: string }
    const items = async () => (await does('GET', `${at()}/messages`)).items as Shown[]
    /** What the agent answers last, once everything settled. */
    const answered = async () => {
      await t.settle()
      return JSON.stringify((await items()).at(-1))
    }
    const says = async (text: string) => {
      await does('POST', `${at()}/messages`, { text })
      return answered()
    }
    /** Writes the person's first message again as `text`, which makes another version. */
    const rewrites = async (text: string) => {
      const first = (await items()).find(({ kind }) => kind === 'message')
      await does('POST', `${at()}/rewrite`, {
        itemId: first?.id,
        parts: [{ type: 'text', text }],
      })
      return answered()
    }
    const note = async () => await t.ports.notes.read({ kind: 'agent', id: t.agent }, 'plan.md')

    test('reads and changes a note in each version of a conversation, once it read it there', async () => {
      await says(call('save_note', { path: 'own/plan.md', text: 'Sow peppers.' }))
      expect(await rewrites(edit('peppers', 'beans'))).toContain(READ_FIRST)
      expect(await says(readNote)).toContain('Sow peppers.')
      expect(await says(edit('peppers', 'beans'))).not.toContain(READ_FIRST)
      expect(await note()).toMatchObject({ value: { text: 'Sow beans.', version: 2 } })
      // A third version read nothing, and the first one read the note before it changed.
      expect(await rewrites(edit('beans', 'leeks'))).toContain(READ_FIRST)
      await does('PUT', `${at()}/branch`, { journal: t.agent })
      expect(await says(edit('beans', 'leeks'))).toContain('changed since you read it')
      expect(await says(readNote)).toContain('Sow beans.')
      await says(edit('beans', 'leeks'))
      expect(await note()).toMatchObject({ value: { text: 'Sow leeks.', version: 3 } })
      // Back in the second version, which read the one before.
      await does('PUT', `${at()}/branch`, { journal: `${t.agent}~1` })
      expect(await says(edit('leeks', 'peas'))).toContain('changed since you read it')
    })

    test('reads a note in a channel before it changes it there', async () => {
      await says(call('save_note', { path: 'own/plan.md', text: 'Sow peppers.' }))
      const { id } = await does('POST', '/channels', { name: 'Garden', agents: [t.agent] })
      const inChannel = async (text: string) => {
        await does('POST', `/conversations/${id as string}/messages`, {
          text: `@Vie-perso ${text}`,
        })
        await t.settle()
        return JSON.stringify((await does('GET', `/conversations/${id as string}/messages`)).items)
      }
      await says(readNote)
      expect(await inChannel(edit('peppers', 'beans'))).toContain(READ_FIRST)
      expect(await note()).toMatchObject({ value: { text: 'Sow peppers.', version: 1 } })
      await inChannel(readNote)
      await inChannel(edit('peppers', 'beans'))
      expect(await note()).toMatchObject({ value: { text: 'Sow beans.', version: 2 } })
    })
  })
