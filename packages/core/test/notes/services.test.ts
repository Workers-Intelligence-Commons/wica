// ADR 0058 on the whole of Wica: an agent keeps notes in Markdown files with six small tools, the
// same services its person uses. It changes its own notes without asking, writes in a shared note
// only once its person agrees, never replaces a version it did not read in the same conversation,
// and never reads another agent's own notes, which its person reads.

import { afterEach, expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { sqliteAgentStore, sqliteSyncLog } from '../../src/platform/sqlite.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

let t: Whole
afterEach(() => t.close())

const ada = asPerson('ada')
let calls = 0
/** A call of the agent `id`, as its model makes one. */
const asAgent = async (id: string, service: string, input: object) =>
  t.wica.services.call(await t.caller(id, `call-${++calls}`), service, input)
const done = (outcome: { type: string; value?: unknown }) => {
  if (outcome.type !== 'done') throw new Error(JSON.stringify(outcome))
  return outcome.value as Record<string, unknown>
}
const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const refused = (outcome: { type: string; refusal?: Refusal }) =>
  outcome.type === 'refused' ? outcome.refusal?.error : outcome.type

test('an agent writes, reads, edits and moves its own notes without asking', async () => {
  t = await whole()
  const written = done(
    await asAgent(t.agent, 'save_note', {
      path: 'own/garden/plan.md',
      text: '# Plan\n\nSow peppers.',
    }),
  )
  expect(written).toMatchObject({ path: 'own/garden/plan.md', version: 1 })
  const read = done(await asAgent(t.agent, 'read_note', { path: 'own/garden/plan.md' }))
  expect(read.text).toBe('1\t# Plan\n2\t\n3\tSow peppers.')
  done(
    await asAgent(t.agent, 'edit_note', {
      path: 'own/garden/plan.md',
      old: 'peppers',
      new: 'chillies',
    }),
  )
  const found = done(await asAgent(t.agent, 'search_notes', { pattern: 'chil+ies', path: 'own/' }))
  expect(found.matches).toEqual([{ path: 'own/garden/plan.md', line: 3, text: 'Sow chillies.' }])
  done(await asAgent(t.agent, 'move_note', { path: 'own/garden/plan.md', to: 'own/plan.md' }))
  done(await asAgent(t.agent, 'move_note', { path: 'own/plan.md', trash: true }))
  // The trash keeps it, out of the way of the folder it left.
  expect(done(await asAgent(t.agent, 'list_notes', { folder: 'own/' }))).toEqual({
    notes: [],
    folders: [],
  })
  expect(
    (done(await asAgent(t.agent, 'list_notes', { folder: 'own/.trash/' })).notes as object[])
      .length,
  ).toBe(1)
  // The person reads them under the agent's root.
  const theirs = (await t.wica.services.byPerson(ada, 'read_note', {
    path: `agent/${t.agent}/.trash/plan.md`,
  })) as { text: string }
  expect(theirs.text).toBe('# Plan\n\nSow chillies.')
})

test('an agent changes a note only at the version it read in the same conversation', async () => {
  t = await whole()
  const path = 'own/plan.md'
  done(await asAgent(t.agent, 'save_note', { path, text: 'one' }))
  // The person corrects the note meanwhile.
  await t.wica.services.byPerson(ada, 'save_note', {
    path: `agent/${t.agent}/plan.md`,
    text: 'two',
    version: 1,
  })
  expect(refused(await asAgent(t.agent, 'save_note', { path, text: 'three' }))).toBe('NoteChanged')
  expect(refused(await asAgent(t.agent, 'edit_note', { path, old: 'two', new: 'six' }))).toBe(
    'NoteChanged',
  )
  done(await asAgent(t.agent, 'read_note', { path }))
  done(await asAgent(t.agent, 'edit_note', { path, old: 'two', new: 'three' }))
  // An edit names an exact passage, there once, or every occurrence.
  done(await asAgent(t.agent, 'save_note', { path, text: 'a b a' }))
  expect(refused(await asAgent(t.agent, 'edit_note', { path, old: 'c', new: 'd' }))).toBe(
    'InvalidRequest',
  )
  expect(refused(await asAgent(t.agent, 'edit_note', { path, old: 'a', new: 'd' }))).toBe(
    'InvalidRequest',
  )
  done(await asAgent(t.agent, 'edit_note', { path, old: 'a', new: 'd', every: true }))
  const person = (await t.wica.services.byPerson(ada, 'read_note', {
    path: `agent/${t.agent}/plan.md`,
  })) as { text: string; version: number }
  expect(person).toMatchObject({ text: 'd b d', version: 5 })
  // A person who names a version that is gone changes nothing.
  const stale = await t.wica.services.byPerson(ada, 'save_note', {
    path: `agent/${t.agent}/plan.md`,
    text: 'old',
    version: 4,
  })
  expect(stale).toBeInstanceOf(Refusal)
  expect((stale as Refusal).error).toBe('NoteChanged')
})

test('a passage is forgotten at its place in the version that was read, and put back there', async () => {
  t = await whole()
  const path = `agent/${t.agent}/plan.md`
  const body = '# Plan\n\n- Sow peas.\n- Sow beans.\n- Sow peas.\n'
  done(await asAgent(t.agent, 'save_note', { path: 'own/plan.md', text: body }))
  const passage = '- Sow peas.\n'
  const at = body.lastIndexOf(passage)
  const edits = (input: object) => t.wica.services.byPerson(ada, 'edit_note', { path, ...input })
  const reads = async () =>
    (await t.wica.services.byPerson(ada, 'read_note', { path })) as {
      text: string
      version: number
    }
  // The second of two alike is the one that goes.
  await edits({ old: passage, new: '', at, version: 1 })
  const without = await reads()
  expect(without).toMatchObject({ text: '# Plan\n\n- Sow peas.\n- Sow beans.\n', version: 2 })
  // What was read before changes nothing any more, and neither does a place that holds other words.
  for (const [input, error] of [
    [{ old: passage, new: '', at: body.indexOf(passage), version: 1 }, 'NoteChanged'],
    [{ old: passage, new: '', at: 0, version: 2 }, 'InvalidRequest'],
  ] as const)
    expect(await edits(input)).toMatchObject({ error })
  expect(await reads()).toEqual(without)
  await edits({ old: '', new: passage, at, version: 2, back: true })
  expect((await reads()).text).toBe(body)
})

/** The notes a call of `gather_notes` gave, by their paths. */
const paths = (gathered: unknown) =>
  (gathered as { groups: { notes: { path: string }[] }[] }).groups
    .flatMap(({ notes }) => notes.map(({ path }) => path))
    .toSorted()

test('a person gathers the notes of each of their agents, and an agent its own and the shared', async () => {
  t = await whole()
  done(await asAgent(t.agent, 'save_note', { path: 'own/one.md', text: 'One' }))
  done(await asAgent(t.other, 'save_note', { path: 'own/two.md', text: 'Two' }))
  await t.wica.services.byPerson(ada, 'save_note', { path: 'person/us.md', text: 'Us' })
  expect(paths(await t.wica.services.byPerson(ada, 'gather_notes', {}))).toEqual(
    [`agent/${t.agent}/one.md`, `agent/${t.other}/two.md`, 'person/us.md'].toSorted(),
  )
  const its = JSON.stringify(done(await asAgent(t.agent, 'gather_notes', {})))
  expect(its).toContain('one.md')
  expect(its).toContain('person/us.md')
  expect(its).not.toContain('two.md')
  // Somebody else gathers nothing of hers.
  expect(paths(await t.wica.services.byPerson(asPerson('bob'), 'gather_notes', {}))).toEqual([])
})

test("an agent asks its person before writing a shared note, and never reads another agent's own", async () => {
  t = await whole()
  const shared = await asAgent(t.agent, 'save_note', { path: 'person/family.md', text: 'Zoé' })
  expect(shared.type).toBe('waiting')
  expect(
    (await t.wica.services.byPerson(ada, 'read_note', { path: 'person/family.md' })) as Refusal,
  ).toBeInstanceOf(Refusal)
  // What its person wrote there, it reads without asking.
  await t.wica.services.byPerson(ada, 'save_note', { path: 'person/family.md', text: 'Zoé' })
  expect(done(await asAgent(t.agent, 'read_note', { path: 'person/family.md' })).text).toBe(
    '1\tZoé',
  )
  done(await asAgent(t.other, 'save_note', { path: 'own/secret.md', text: 'mine' }))
  expect(refused(await asAgent(t.agent, 'read_note', { path: `agent/${t.other}/secret.md` }))).toBe(
    'Forbidden',
  )
  expect(
    (
      (await t.wica.services.byPerson(ada, 'read_note', {
        path: `agent/${t.other}/secret.md`,
      })) as { text: string }
    ).text,
  ).toBe('mine')
  // Another person reaches none of them.
  const bob = await t.wica.services.byPerson(asPerson('bob'), 'read_note', {
    path: `agent/${t.other}/secret.md`,
  })
  expect((bob as Refusal).error).toBe('UnknownNote')
})

test("an organization's members read its notes, and only its administrators the instance's write", async () => {
  t = await whole()
  const bob = asPerson('bob')
  await t.wica.services.byPerson(ada, 'save_note', { path: 'instance/rules.md', text: 'Be kind.' })
  expect(
    (
      (await t.wica.services.byPerson(bob, 'read_note', { path: 'instance/rules.md' })) as {
        text: string
      }
    ).text,
  ).toBe('Be kind.')
  const tried = await t.wica.services.byPerson(bob, 'save_note', {
    path: 'instance/rules.md',
    text: 'Be quick.',
    version: 1,
  })
  expect((tried as Refusal).error).toBe('Forbidden')
  await t.wica.services.byPerson(bob, 'save_note', { path: 'organization/acme/a.md', text: 'A' })
  const outsider = await t.wica.services.byPerson(asPerson('eve'), 'read_note', {
    path: 'organization/acme/a.md',
  })
  expect((outsider as Refusal).error).toBe('Forbidden')
  // A path never leaves its root.
  const climbing = await t.wica.services.byPerson(ada, 'read_note', {
    path: 'person/../organization/acme/a.md',
  })
  expect((climbing as Refusal).error).toBe('InvalidRequest')
})

test('the general note stays short, and an agent made before notes finds its memory there', async () => {
  t = await whole()
  expect(
    refused(
      await asAgent(t.agent, 'save_note', { path: 'own/general.md', text: 'x'.repeat(4001) }),
    ),
  ).toBe('InvalidRequest')
  // Its pinned memory, written before notes.
  value(await sqliteAgentStore(t.db, sqliteSyncLog).setMemory(t.other, 'Ada sows in February.'))
  const say = async (text: string) => {
    value(await t.wica.agents.send('ada', t.other, [{ type: 'text', text }]))
    await t.settle()
  }
  await say('hello')
  t.later(7 * 60)
  await say('a new day')
  const view = JSON.stringify(t.model.requests.at(-1)?.view ?? [])
  expect(view).toContain('Ada sows in February.')
  const note = (await t.wica.services.byPerson(ada, 'read_note', {
    path: `agent/${t.other}/general.md`,
  })) as { text: string }
  expect(note.text).toBe('Ada sows in February.')
})

test('a conversation without agent has no tool for notes', async () => {
  t = await whole()
  const created = (await t.wica.services.byPerson(ada, 'start_conversation', {})) as { id: string }
  const outcome = await asAgent(created.id, 'list_notes', {})
  expect(refused(outcome)).toBe('Forbidden')
  // An agent has the six tools from the start; a quick question has none of them.
  const toolsOf = async (id: string) => {
    value(await t.wica.agents.send('ada', id, [{ type: 'text', text: 'hello' }]))
    await t.settle()
    return t.model.requests.at(-1)?.tools.map((tool) => tool.name) ?? []
  }
  const six = ['list_notes', 'search_notes', 'read_note', 'save_note', 'edit_note', 'move_note']
  expect(await toolsOf(t.agent)).toEqual(expect.arrayContaining(six))
  expect((await toolsOf(created.id)).filter((name) => six.includes(name))).toEqual([])
})

test('a search that would take for ever is stopped, and leaves the notes searchable', async () => {
  t = await whole()
  done(await asAgent(t.agent, 'save_note', { path: 'own/a.md', text: `${'a'.repeat(60)}!` }))
  const slow = await asAgent(t.agent, 'search_notes', { pattern: '(a+)+$', path: 'own/' })
  expect(refused(slow)).toBe('InvalidRequest')
  expect(JSON.stringify(slow)).toContain('took too long')
  const found = done(await asAgent(t.agent, 'search_notes', { pattern: 'a!$', path: 'own/' }))
  expect(found.matches).toHaveLength(1)
}, 20_000)

test('a search looks through long notes to the end, and gives no more lines than it may', async () => {
  t = await whole()
  const filler = `${'é'.repeat(99)}\n`.repeat(7_000)
  done(await asAgent(t.agent, 'save_note', { path: 'own/a.md', text: `First\n${filler}Second` }))
  done(await asAgent(t.agent, 'save_note', { path: 'own/b.md', text: 'Third' }))
  const search = async (pattern: string) =>
    done(await asAgent(t.agent, 'search_notes', { pattern, path: 'own/', ignore_case: true }))
  expect(await search('first|second|third')).toEqual({
    matches: [
      { path: 'own/a.md', line: 1, text: 'First' },
      { path: 'own/a.md', line: 7_002, text: 'Second' },
      { path: 'own/b.md', line: 1, text: 'Third' },
    ],
  })
  const many = await search('É')
  expect(many.matches).toHaveLength(200)
  expect(many.more).toBe(true)
}, 20_000)
