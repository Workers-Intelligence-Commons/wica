// ADR 0108 on the whole of Wica: a Wicamarade and its person change its look, each change is undone
// whoever made it, an image on the wall is taken from nothing else that keeps it, and only those who
// manage the Wicamarade change anything.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  type FileView,
  fileUri,
  type LookView,
} from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { UNDO_MAX } from '../../src/look/look.ts'
import { Refusal } from '../../src/services/port.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

setDefaultTimeout(30_000)
let t: Whole
afterEach(() => t.close())

let calls = 0
const asAgent = async (service: string, input: object = {}) =>
  t.wica.services.call(await t.caller(t.agent, `look-${++calls}`), service, input)
const byAgent = async (service: string, input: object = {}) => {
  const answer = await asAgent(service, input)
  if (answer.type !== 'done') throw new Error(JSON.stringify(answer))
  return answer.value as LookView
}
const as = (person: string) => (service: string, input: object) =>
  t.wica.services.byPerson(asPerson(person), service, input as never)
const by = async (person: string, service: string, input: object = {}) => {
  const got = await as(person)(service, { agent: t.agent, ...input })
  if (got instanceof Refusal) throw new Error(`${got.error} ${got.reason}`)
  return got as LookView
}
const error = (answer: unknown) => (answer instanceof Refusal ? answer.error : 'done')
/** What one sees of a look, without who made it. */
const seen = ({ wears, room }: LookView) => ({ wears, room })

const asks = async (person: string, path: string, init: RequestInit = {}) =>
  t.wica.app.fetch(
    new Request(`http://localhost/api${path}`, {
      ...init,
      headers: {
        ...(await arrive(t.ports.auth, person)),
        origin: 'http://localhost',
        ...(init.headers as Record<string, string>),
      },
    }),
  )
/** Sends an image to a room, as the interface does before it hangs it. */
const sends = async (words: string, room = t.agent, type = 'image/png'): Promise<string> => {
  const sent = await asks('ada', `/conversations/${room}/files?name=cat.png`, {
    method: 'POST',
    body: words,
    headers: { 'content-type': type, 'content-length': String(words.length) },
  })
  expect(sent.status).toBe(201)
  return ((await sent.json()) as FileView).id
}
const bytesOf = async (file: string) => {
  const read = await asks('ada', `/files/${file}`)
  return read.status === 200 ? read.text() : read.status
}
const pictureOf = ({ room }: LookView) => room.picture?.file ?? ''

describe('undoing', () => {
  test('takes back one change at a time, whoever made it, down to the start', async () => {
    t = await whole()
    const start = await by('ada', 'read_look')
    const dressed = await byAgent('dress_crab', { hat: 'beret' })
    const painted = await by('ada', 'decorate_room', { wall: 'red' })
    const furnished = await byAgent('decorate_room', { objects: [{ place: 2, object: 'plant' }] })
    expect(furnished).toMatchObject({
      wears: { hat: 'beret' },
      room: { wall: 'red', objects: [{ place: 2, object: 'plant' }] },
      changed: { by: { kind: 'agent', id: t.agent } },
      undoes: true,
    })
    // Who made the change that shows now comes back with it.
    expect(await by('ada', 'undo_look')).toEqual(painted)
    expect(await byAgent('undo_look')).toEqual(dressed)
    expect(await by('ada', 'undo_look')).toEqual(start)
    expect(start.undoes).toBe(false)
    expect(error(await as('ada')('undo_look', { agent: t.agent }))).toBe('InvalidRequest')
  })

  test('putting everything back is a change, undone as any other', async () => {
    t = await whole()
    const start = await by('ada', 'read_look')
    await byAgent('dress_crab', { hat: 'beret' })
    const before = await by('ada', 'decorate_room', { wall: 'red' })
    const reset = await by('ada', 'reset_look')
    expect(seen(reset)).toEqual(seen(start))
    expect(reset.undoes).toBe(true)
    expect(await by('ada', 'undo_look')).toEqual(before)
  })

  test('changes made at the same moment are all kept, and undone one by one', async () => {
    t = await whole()
    const start = await by('ada', 'read_look')
    const places = [1, 2, 3, 4]
    await Promise.all([
      byAgent('dress_crab', { hat: 'beret' }),
      ...places.map((place) =>
        by('ada', 'decorate_room', { objects: [{ place, object: 'plant' }] }),
      ),
    ])
    const all = await by('ada', 'read_look')
    expect(all.wears).toEqual({ hat: 'beret' })
    expect(all.room.objects.map(({ place }) => place)).toEqual(places)
    for (let n = 0; n < places.length + 1; n++) await by('ada', 'undo_look')
    expect(await by('ada', 'read_look')).toEqual(start)
  })
})

describe('an image on the wall', () => {
  test('taken down stays as long as undoing can bring it back, and goes after', async () => {
    t = await whole()
    const file = await sends('a cat')
    // Sent for the wall alone, it is not copied.
    expect(pictureOf(await by('ada', 'hang_picture', { file, words: 'My cat' }))).toBe(file)
    await by('ada', 'take_down_picture')
    expect(await bytesOf(file)).toBe('a cat')
    expect(pictureOf(await by('ada', 'undo_look'))).toBe(file)
    expect(await bytesOf(file)).toBe('a cat')
    await by('ada', 'take_down_picture')
    for (let n = 0; n < UNDO_MAX; n++) {
      expect([n, await bytesOf(file)]).toEqual([n, 'a cat'])
      await by('ada', 'decorate_room', { wall: n % 2 === 0 ? 'red' : 'paper' })
    }
    expect(await bytesOf(file)).toBe(404)
  })

  test('kept on the shelf while it hangs, each stays when the other goes', async () => {
    t = await whole()
    const file = await sends('a cat')
    await by('ada', 'hang_picture', { file })
    const kept = async () => {
      const { things } = (await as('ada')('keep_file_on_shelf', {
        conversation: t.agent,
        file,
      })) as { things: { id: string }[] }
      return things[0]!.id
    }
    const onShelf = async (thing: string) => {
      const read = (await as('ada')('read_from_shelf', { thing })) as { file?: { id: string } }
      return bytesOf(read.file?.id ?? '')
    }
    const first = await kept()
    expect(error(await as('ada')('erase_from_shelf', { thing: first }))).toBe('done')
    expect(await bytesOf(file)).toBe('a cat')
    const second = await kept()
    // The wall lets go of it for good.
    await by('ada', 'take_down_picture')
    for (let n = 0; n < UNDO_MAX; n++)
      await by('ada', 'decorate_room', { wall: n % 2 === 0 ? 'red' : 'paper' })
    expect(await bytesOf(file)).toBe(404)
    expect(await onShelf(second)).toBe('a cat')
  })

  test('hung from the shelf, from a message or from another room, it is a copy', async () => {
    t = await whole()
    const shelved = await sends('on the shelf')
    const { things } = (await as('ada')('keep_file_on_shelf', {
      conversation: t.agent,
      file: shelved,
    })) as { things: { id: string }[] }
    const said = await sends('in a message')
    await t.wica.agents.send('ada', t.agent, [
      { type: 'file', uri: fileUri(said), mediaType: 'image/png', sha256: 'x' },
    ])
    await t.settle()
    const elsewhere = await sends('in another room', t.other)
    for (const [file, words] of [
      [shelved, 'on the shelf'],
      [said, 'in a message'],
      [elsewhere, 'in another room'],
    ] as const) {
      const hung = pictureOf(await by('ada', 'hang_picture', { file }))
      expect(hung).not.toBe(file)
      expect(await bytesOf(hung)).toBe(words)
    }
    const hung = pictureOf(await by('ada', 'read_look'))
    await as('ada')('erase_from_shelf', { thing: things[0]!.id })
    await asks('ada', `/files/${elsewhere}`, { method: 'DELETE' })
    expect(await bytesOf(hung)).toBe('in another room')
    expect(await bytesOf(said)).toBe('in a message')
    // The file of the wall is taken down from the wall alone.
    expect((await asks('ada', `/files/${hung}`, { method: 'DELETE' })).status).toBe(403)
  })

  test('is never one that can hold something to run', async () => {
    t = await whole()
    const file = await sends('<svg/>', t.agent, 'image/svg+xml')
    expect(error(await as('ada')('hang_picture', { agent: t.agent, file }))).toBe('InvalidRequest')
  })
})

describe('who changes it', () => {
  const CHANGES = [
    ['dress_crab', { hat: 'beret' }],
    ['decorate_room', { wall: 'red' }],
    ['take_down_picture', {}],
    ['undo_look', {}],
    ['reset_look', {}],
  ] as const

  test('a Wicamarade changes its own without asking, and asks for that of another', async () => {
    t = await whole()
    const file = await sends('a cat', t.other)
    for (const [service, input] of CHANGES) {
      expect([service, (await asAgent(service, input)).type]).toEqual([service, 'done'])
      expect([service, (await asAgent(service, { ...input, agent: t.other })).type]).toEqual([
        service,
        'waiting',
      ])
    }
    // It hangs what is in its own room alone: the other room is not its to read.
    expect(await asAgent('hang_picture', { file })).toMatchObject({
      refusal: { error: 'UnknownFile' },
    })
  })

  test('someone else reads it once they see the room, and changes it once they manage it', async () => {
    t = await whole()
    const file = await sends('a cat')
    const every = [...CHANGES, ['hang_picture', { file }]] as const
    const tried = async () => {
      const came: string[] = []
      for (const [service, input] of every)
        came.push(error(await as('bob')(service, { agent: t.agent, ...input })))
      return new Set(came)
    }
    const give = async (level: 'see' | 'use' | 'manage') => {
      const to = { kind: 'person', personId: 'bob' } as const
      const given = { to, level, givenBy: 'ada', givenAt: t.now() }
      expect((await t.ports.access.give('agent', t.agent, given)).ok).toBe(true)
    }
    await byAgent('dress_crab', { hat: 'beret' })
    const before = await by('ada', 'read_look')
    expect(error(await as('bob')('read_look', { agent: t.agent }))).toBe('UnknownConversation')
    expect(await tried()).toEqual(new Set(['UnknownConversation']))
    for (const level of ['see', 'use'] as const) {
      await give(level)
      expect(await by('bob', 'read_look')).toEqual(before)
      expect(await tried()).toEqual(new Set(['Forbidden']))
    }
    expect(await by('ada', 'read_look')).toEqual(before)
    await give('manage')
    expect(await tried()).toEqual(new Set(['done']))
    expect((await by('ada', 'read_look')).changed?.by).toMatchObject({ kind: 'person', id: 'bob' })
    // An image of a room Bob does not see stays out of his reach.
    const hers = await sends('a letter', t.other)
    expect(error(await as('bob')('hang_picture', { agent: t.agent, file: hers }))).toBe(
      'UnknownFile',
    )
  })
})
