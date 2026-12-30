// What a link that gives a copy lets out of a Wicamarade (ADR 0109), on the whole of Wica: the copy
// holds the text its owner read, and nothing of what the Wicamarade lived, was given or keeps.

import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test'
import type { CopyLinkView, CopyOfferView } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { acquainted } from '../fixtures/contacts.ts'
import { filled } from '../fixtures/filled-wica.ts'
import { arrive } from '../fixtures/signed-in.ts'
import type { Whole } from '../fixtures/whole-wica.ts'

setDefaultTimeout(30_000)
let t: Whole
/** The image on the wall of Ada's. */
let image: string

const as = async (person: string, service: string, input: object = {}) =>
  t.wica.services.byPerson(asPerson(person), service, input as never)
const by = async <A = { readonly id: string }>(person: string, service: string, input?: object) => {
  const got = await as(person, service, input)
  if (got instanceof Refusal) throw new Error(`${service}: ${got.error} ${got.reason}`)
  return got as A
}
const error = (answer: unknown) => (answer instanceof Refusal ? answer.error : 'done')
const TEXT = 'You help someone grow vegetables.'
const gives = (more: object = {}) =>
  by<CopyLinkView & { readonly token: string }>('ada', 'make_copy_link', {
    agent: t.agent,
    name: 'Gardener',
    about: 'It plans a garden.',
    instructions: TEXT,
    ...more,
  })
/** What the page of the link asks for, signed in or not. */
const opens = async (token: string, person?: string) => {
  const response = await t.wica.app.request('/auth/copies', {
    method: 'POST',
    headers: {
      ...(person === undefined ? {} : await arrive(t.ports.auth, person)),
      'content-type': 'application/json',
      origin: 'http://localhost',
    },
    body: JSON.stringify({ token }),
  })
  return { status: response.status, body: (await response.json()) as CopyOfferView }
}
/** Every row of the database, each under its table. */
const rows = () =>
  Object.entries(t.read()).flatMap(([table, text]) =>
    (JSON.parse(text) as unknown[]).map((row) => `${table} ${JSON.stringify(row)}`),
  )

beforeEach(async () => {
  t = await filled()
  await by('ada', 'save_note', { path: `agent/${t.agent}/general.md`, text: 'Ada is ill.' })
  await by('ada', 'save_note', { path: `agent/${t.agent}/diary.md`, text: 'Ada sleeps badly.' })
  await by('ada', 'send_to_conversation', { conversation: t.agent, text: 'I owe Leo money.' })
  await by('ada', 'set_agent_timer', { agent: t.agent, note: 'Call the clinic', inMinutes: 60 })
  await acquainted(t.ports, 'ada', 'bob')
  await by('ada', 'give_access', {
    thing: { kind: 'agent', id: t.agent },
    with: { kind: 'person', id: 'bob' },
    level: 'manage',
  })
  const sent = await t.wica.app.request(`/api/conversations/${t.agent}/files?name=family.png`, {
    method: 'POST',
    headers: {
      ...(await arrive(t.ports.auth, 'ada')),
      'content-type': 'image/png',
      'content-length': '6',
      origin: 'http://localhost',
    },
    body: 'family',
  })
  image = ((await sent.json()) as { id: string }).id
  await by('ada', 'dress_crab', { agent: t.agent, hat: 'beret' })
  await by('ada', 'hang_picture', { agent: t.agent, file: image })
  await t.settle()
})
afterEach(() => t.close())

test('a copy holds its text and its look, and nothing its Wicamarade lived, was given or keeps', async () => {
  const link = await gives()
  // She reads it before she accepts.
  expect((await opens(link.token, 'dora')).body).toMatchObject({ instructions: TEXT, takes: true })
  await t.settle()
  const before = new Set(rows())
  const { id } = await by('dora', 'take_copy', { token: link.token })
  await t.settle()
  // Every row the copy added or changed, whichever table a later feature puts it in.
  const added = rows().filter((row) => !before.has(row) && !row.startsWith('service_calls '))
  expect(added.join('\n')).toContain(TEXT)
  expect(added.join('\n')).toContain('beret')
  for (const hidden of [
    'Ada is ill',
    'sleeps badly',
    'I owe Leo',
    'Call the clinic',
    'Dear all',
    'It plans a garden',
    'Vie perso',
    t.agent,
    t.other,
    image,
    link.id,
    link.token,
    '-mine',
    '"ada"',
    '"bob"',
  ])
    expect([hidden, added.filter((row) => row.includes(hidden))]).toEqual([hidden, []])
  const copy = await by<Record<string, unknown>>('dora', 'read_agent', { agent: id })
  expect(copy).toMatchObject({ name: 'Gardener' })
  const look = await by<{ room: { picture: unknown } }>('dora', 'read_look', { agent: id })
  expect(look).toMatchObject({ wears: { hat: 'beret' }, room: { picture: null } })
  // It is Dora's alone, and Ada's is no more open to her than before.
  expect(error(await as('ada', 'read_agent', { agent: id }))).not.toBe('done')
  expect(error(await as('dora', 'read_agent', { agent: t.agent }))).not.toBe('done')
})

test('what leaves is the text its owner read, whatever the Wicamarade becomes', async () => {
  const link = await gives()
  await by('ada', 'save_note', { path: `agent/${t.agent}/general.md`, text: 'Ada moved.' })
  await by('ada', 'change_agent', { agent: t.agent, name: 'Secret plans' })
  await by('ada', 'dress_crab', { agent: t.agent, hat: 'cap' })
  const { status, body } = await opens(link.token)
  expect(status).toBe(200)
  expect(body).toMatchObject({ name: 'Gardener', about: 'It plans a garden.', instructions: TEXT })
  // Someone not signed in reads the names of the services, and of no skill.
  expect(body).toMatchObject({ skills: [], takes: false })
  expect(JSON.stringify(body)).not.toContain('Ada is ill')
  const { id } = await by('bob', 'take_copy', { token: link.token })
  expect(await by<object>('bob', 'read_look', { agent: id })).toMatchObject({
    wears: { hat: 'beret' },
  })
  // The general note of the Wicamarade did not change as its text was given.
  expect(
    JSON.stringify(await by('ada', 'read_note', { path: `agent/${t.agent}/general.md` })),
  ).toContain('Ada moved.')
})

test('only its owner gives a copy, and an agent only proposes one', async () => {
  // Bob manages it, and Dora has nothing.
  await arrive(t.ports.auth, 'dora')
  for (const person of ['bob', 'dora'])
    expect(
      error(await as(person, 'make_copy_link', { agent: t.agent, name: 'Mine', instructions: '' })),
    ).not.toBe('done')
  const call = await t.wica.services.call(await t.caller(t.agent, 'proposes'), 'make_copy_link', {
    agent: t.agent,
    name: 'Gardener',
    instructions: TEXT,
  })
  expect(call.type).not.toBe('done')
  expect(await by<{ links: unknown[] }>('ada', 'list_copy_links')).toEqual({ links: [] })
})

test('a copy a Wicamarade on YOLO proposes is held as it is, never freed, and works where it says', async () => {
  const link = await by<{ token: string }>('ada', 'make_copy_link', {
    agent: t.agent,
    name: 'Gardener',
    instructions: TEXT,
  })
  const made = await t.wica.agents.create('ada', { name: 'Shop', organizationId: 'acme' })
  if (!made.ok) throw new Error('not made')
  for (const [agent, place] of [
    [made.value.id, 'acme'],
    [t.other, null],
  ] as const) {
    const level = { kind: 'agent', agentId: agent } as const
    await t.ports.permissions.set(level, {}, 'yolo')
    await t.ports.permissions.set(level, { action: 'notes.edit' }, 'no')
    await t.ports.permissions.set(level, { action: 'agent.create' }, 'ask')
    const caller = await t.caller(agent, 'takes')
    const asked = await t.wica.services.call(caller, 'propose_change', {
      tool: 'take_copy',
      input: { token: link.token },
    })
    if (asked.type !== 'waiting' || asked.wait.for !== 'proposal') throw new Error(asked.type)
    expect([place, asked.wait.says.includes('“Acme”')]).toEqual([place, place !== null])
    expect(/Il travaille pour \S?\s?Acme/u.test(asked.wait.saysIn?.fr ?? '')).toBe(place !== null)
    const before = await t.wica.agents.list('ada')
    expect(await t.wica.services.decide(asPerson('ada'), caller, { answer: 'allow' })).toEqual({})
    const after = await t.wica.agents.list('ada')
    if (!before.ok || !after.ok) throw new Error('no list')
    const [copy] = after.value.filter(({ id }) => !before.value.some((it) => it.id === id))
    expect(copy?.organizationId).toBe(place)
    const held = await t.ports.permissions.at({ kind: 'agent', agentId: copy?.id ?? '' })
    expect(held.ok && held.value.map(({ answer }) => answer).toSorted()).toEqual(['ask', 'no'])
  }
})

test('the link opens to nobody blocked, nor once it is cut, and the copies stay', async () => {
  const link = await gives()
  const { id } = await by('bob', 'take_copy', { token: link.token })
  // Only who made it lists it and cuts it.
  expect(await by<{ links: unknown[] }>('bob', 'list_copy_links')).toEqual({ links: [] })
  expect(error(await as('bob', 'cut_copy_link', { link: link.id }))).not.toBe('done')
  const blocked = await t.ports.contacts.block('ada', 'bob', t.now())
  expect(blocked.ok).toBe(true)
  expect(await opens(link.token, 'bob')).toMatchObject({ body: { error: 'LinkEnded' } })
  expect(error(await as('bob', 'take_copy', { token: link.token }))).toBe('LinkEnded')
  expect((await opens(link.token)).status).toBe(200)
  await by('ada', 'cut_copy_link', { link: link.id })
  expect(await opens(link.token)).toMatchObject({ body: { error: 'LinkEnded' } })
  expect(await by<object>('bob', 'read_agent', { agent: id })).toMatchObject({ name: 'Gardener' })
})

test('a copy taken again after a lost answer is the same Wicamarade', async () => {
  const link = await gives()
  const takes = (person: string, action?: string) =>
    by(person, 'take_copy', { token: link.token, action }).then(({ id }) => id)
  const count = async (person: string) => {
    const all = await t.wica.agents.list(person)
    return all.ok ? all.value.length : -1
  }
  const before = await count('bob')
  const [id, twin] = await Promise.all([takes('bob', 'one'), takes('bob', 'one')])
  expect([twin, await takes('bob', 'one')]).toEqual([id, id])
  expect(await count('bob')).toBe(before + 1)
  // What they changed since stays.
  const note = `agent/${id}/general.md`
  await by('bob', 'save_note', { path: note, text: 'You grow roses.' })
  await by('bob', 'dress_crab', { agent: id, hat: 'cap' })
  await takes('bob', 'one')
  expect(JSON.stringify(await by('bob', 'read_note', { path: note }))).toContain('roses')
  expect(await by<object>('bob', 'read_look', { agent: id })).toMatchObject({
    wears: { hat: 'cap' },
  })
  // A copy asked for apart, and one of someone else under the same name, are others.
  await arrive(t.ports.auth, 'dora')
  const others = [await takes('bob', 'two'), await takes('bob'), await takes('dora', 'one')]
  expect(new Set([id, ...others]).size).toBe(4)
})

test('a copy cut half-way is finished when it is taken again', async () => {
  const link = await gives()
  const asked = { token: link.token, action: 'one' }
  // Wica stops before the copy has its text, so nothing takes back what it made.
  const { write } = t.ports.notes
  await new Promise<void>((resolve) => {
    Object.assign(t.ports.notes, { write: () => (resolve(), new Promise(() => undefined)) })
    void as('bob', 'take_copy', asked)
  })
  Object.assign(t.ports.notes, { write })
  const restarted = t.started()
  const taken = await restarted.services.byPerson(asPerson('bob'), 'take_copy', asked as never)
  const { id } = taken as { readonly id: string }
  const own = await t.wica.agents.list('bob')
  expect(own.ok && own.value.map((it) => it.id)).toEqual([id])
  const text = await by('bob', 'read_note', { path: `agent/${id}/general.md` })
  expect(JSON.stringify(text)).toContain(TEXT)
})

test('the link stays open in the trash, and ends once its Wicamarade is erased for good', async () => {
  const link = await gives()
  await by('ada', 'trash_conversation', { conversation: t.agent })
  expect((await opens(link.token)).status).toBe(200)
  await by('ada', 'erase_conversation', { conversation: t.agent })
  await t.settle()
  expect(await opens(link.token)).toMatchObject({ body: { error: 'LinkEnded' } })
})
