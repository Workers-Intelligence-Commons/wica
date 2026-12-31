// The Wicamarades of two people together on Cloudflare itself, as far as Miniflare runs it: the
// Worker as Wrangler builds it, a Durable Object for each person and their alarms (ADR 0082). What
// they may do there is in `between-owners.test.ts`; here is what only the platform shows, such as
// requests between two real objects, and everything stopping in the middle of a turn.

import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test'
import { acquainted } from './fixtures/contacts.ts'
import { arrive } from './fixtures/signed-in.ts'
import { wicaInMiniflare } from './fixtures/wica-in-miniflare.ts'

setDefaultTimeout(120_000)

type Person = 'ada' | 'bob'
let wica: Awaited<ReturnType<typeof wicaInMiniflare>>
let headers: Record<Person, Record<string, string>>
let hers: string
let his: string

const does = async (person: Person, method: string, path: string, body?: unknown) => {
  const { status, text } = await wica.fetch(path, {
    method,
    headers: { ...headers[person], 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${text}`)
  return (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
}
const read = async (id: string, person: Person = 'ada') =>
  JSON.stringify(await does(person, 'GET', `/api/conversations/${id}/messages`))
const write = (id: string, text: string) =>
  does('ada', 'POST', `/api/conversations/${id}/messages`, { text })

/** Waits until the conversation says `what`, as someone looking at it does. */
async function until(what: string, id: string) {
  for (let tries = 0; tries < 400; tries++) {
    const said = await read(id)
    if (said.includes(what)) return said
    await Bun.sleep(100)
  }
  throw new Error(`"${what}" never came: ${await read(id)}`)
}
const note = (path: string) => `CALL save_note ${JSON.stringify({ path, text: 'It ran.' })}`
const times = (text: string, what: string) => text.split(what).length - 1

beforeEach(async () => {
  wica = await wicaInMiniflare()
  headers = { ada: await arrive(wica.ports.auth, 'ada'), bob: await arrive(wica.ports.auth, 'bob') }
  await acquainted(wica.ports, 'ada', 'bob')
  hers = (await does('ada', 'POST', '/api/agents', { name: 'Vie perso' })).id as string
  his = (await does('bob', 'POST', '/api/agents', { name: 'Gardener' })).id as string
  await does('bob', 'PUT', `/api/access/agent/${his}`, {
    with: { kind: 'person', id: 'ada' },
    level: 'use',
  })
})
afterEach(() => wica.close())

test('they write to each other, and share a channel until Bob takes his access back', async () => {
  await write(hers, `CALL write_to_agent ${JSON.stringify({ agent: his, text: note('own/a.md') })}`)
  const said = await until('Got: ', hers)
  const pair = /conversation\\*":\\*"([^"\\]+)/u.exec(said)?.[1] ?? ''
  await until('Got: ', pair)
  const { id } = await does('ada', 'POST', '/api/channels', {
    name: 'Garden',
    agents: [hers, his],
  })
  const channel = id as string
  await write(channel, `@Gardener @Vie-perso ${note('own/b.md')}`)
  await until('Got: ', channel)
  for (let tries = 0; tries < 100 && times(await read(channel), 'Got: ') < 2; tries++)
    await Bun.sleep(100)
  expect(times(await read(channel), 'Got: ')).toBe(2)
  await does('bob', 'DELETE', `/api/access/agent/${his}`, { with: { kind: 'person', id: 'ada' } })
  const left = async () =>
    (await does('ada', 'PATCH', `/api/channels/${channel}`, { name: 'Garden' })).members
  for (let tries = 0; tries < 50 && ((await left()) as string[]).length > 1; tries++)
    await Bun.sleep(100)
  expect(await left()).toEqual([hers])
})

test('blocking Bob takes his out of a channel of Ada, though another object keeps it', async () => {
  const { id } = await does('ada', 'POST', '/api/channels', { name: 'Garden', agents: [hers, his] })
  await does('ada', 'PUT', '/api/blocks/bob', {})
  const renamed = await does('ada', 'PATCH', `/api/channels/${id as string}`, { name: 'Garden' })
  expect(renamed.members).toEqual([hers])
})

test('what the objects ask each other is closed to whoever comes from outside', async () => {
  const init = { method: 'POST', body: JSON.stringify([his]) }
  for (const who of [headers.ada, headers.bob, {}]) {
    const asked = { ...init, headers: { ...who, 'content-type': 'application/json' } }
    for (const path of ['/.wica/neighbour/look', '/api/../.wica/neighbour/look'])
      expect((await wica.fetch(path, asked)).status).toBe(404)
  }
})

test('everything stops while his works, and what it owes comes once Cloudflare is back', async () => {
  const { id } = await does('ada', 'POST', '/api/channels', {
    name: 'Garden',
    agents: [hers, his],
  })
  const channel = id as string
  const reached = Promise.withResolvers<void>()
  let asked = 0
  wica.hears(async ({ text, fromTool }) => {
    if (fromTool || !text.includes('own/ran.md') || ++asked > 1) return
    reached.resolve()
    await wica.gone()
  })
  await write(channel, `@Gardener ${note('own/ran.md')}`)
  await reached.promise
  await wica.cut()
  // Nobody opens anything of Bob's: his object wakes by itself, and asks the model again.
  const said = await until('Got: ', channel)
  expect([times(said, 'Got: '), asked]).toEqual([1, 2])
  const seat = await read(`${channel}:${his}`, 'bob')
  expect(times(seat, 'CALL save_note')).toBe(1)
})
