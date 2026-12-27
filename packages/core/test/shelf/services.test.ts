// ADR 0073 on the whole of Wica: a person and their Wicamarades keep things on the shelf of a room
// and change the same texts at once. No word either wrote is lost, what was changed is visible and
// can be brought back, and only those who may see the room reach its shelf.

import { afterEach, describe, expect, test } from 'bun:test'
import type {
  SavedTextView,
  TextVersionView,
  ThingContentView,
  ThingView,
} from '@workers-intelligence-commons/wica-client/api'
import { shelfStream } from '@workers-intelligence-commons/wica-client/protocol'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { agentStreamRights } from '../../src/api/rights.ts'
import { asPerson } from '../../src/authz/port.ts'
import { passageIn, placeWritten } from '@workers-intelligence-commons/wica-client/passage'
import { Refusal } from '../../src/services/port.ts'
import { OFF_MS } from '../../src/shelf/shelf.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

let t: Whole
afterEach(() => t.close())

const ada = asPerson('ada')
let calls = 0
const asAgent = async (id: string, service: string, input: object) =>
  t.wica.services.call(await t.caller(id, `call-${++calls}`), service, input)
const done = (outcome: { type: string; value?: unknown }) => {
  if (outcome.type !== 'done') throw new Error(Bun.inspect(outcome))
  return outcome.value as Record<string, unknown>
}
const refused = (outcome: { type: string; refusal?: Refusal }) =>
  outcome.type === 'refused' ? outcome.refusal?.error : outcome.type
const asAda = async <A = unknown>(service: string, input: object): Promise<A> => {
  const answer = await t.wica.services.byPerson(ada, service, input as never)
  if (answer instanceof Refusal) throw new Error(`${service}: ${answer.error} ${answer.reason}`)
  return answer as A
}
const listed = async (room: string, more: object = {}) =>
  (
    await asAda<{ things: (ThingView & { open?: true })[] }>('list_shelf', {
      conversation: room,
      ...more,
    })
  ).things

/** A letter on the shelf of the first Wicamarade, which it wrote. */
async function letter(text = '# Letter\n\nDear all,\n\nWe meet on Monday in the hall.\n\nAda') {
  t = await whole()
  const { id } = done(await asAgent(t.agent, 'write_on_shelf', { name: 'Letter', text }))
  return id as string
}

describe('a text two people write at once', () => {
  test('keeps what both wrote, whoever saves last', async () => {
    const thing = await letter()
    const read = await asAda<ThingContentView>('read_from_shelf', { thing })
    const was = read.text!
    // The Wicamarade changes a passage while the person types from the text they had.
    done(await asAgent(t.agent, 'edit_on_shelf', { thing, old: 'Monday', new: 'Tuesday' }))
    const saved = await asAda<SavedTextView>('write_on_shelf', {
      thing,
      was,
      text: was.replace('Dear all', 'Dear neighbours'),
      action: 'one',
    })
    expect(saved.text).toBe(was.replace('Dear all', 'Dear neighbours').replace('Monday', 'Tuesday'))
    expect(saved).toMatchObject({ twice: false, version: 3 })
    // Then the Wicamarade writes the whole text again from the version it had read.
    const again = done(
      await asAgent(t.agent, 'write_on_shelf', {
        thing,
        version: 1,
        text: `${was}\n\nPS: bring cups.`,
      }),
    )
    expect(again.note).toContain('kept with yours')
    const { text } = await asAda<ThingContentView>('read_from_shelf', { thing })
    for (const word of ['neighbours', 'Tuesday', 'bring cups']) expect(text).toContain(word)
  })

  test('keeps the lines of both when they changed the same words, and says so', async () => {
    const thing = await letter()
    const { text: was } = await asAda<ThingContentView>('read_from_shelf', { thing })
    done(await asAgent(t.agent, 'edit_on_shelf', { thing, old: 'Monday', new: 'Friday' }))
    const saved = await asAda<SavedTextView>('write_on_shelf', {
      thing,
      was,
      text: was!.replace('Monday', 'Sunday'),
    })
    expect(saved.twice).toBe(true)
    expect(saved.text).toContain('We meet on Sunday in the hall.\n\nWe meet on Friday in the hall.')
  })

  test('takes a save sent twice once', async () => {
    const thing = await letter('one')
    const save = { thing, was: 'one', text: 'one two', action: 'same' }
    await asAda('write_on_shelf', save)
    const again = await asAda<SavedTextView>('write_on_shelf', save)
    expect(again).toMatchObject({ text: 'one two', version: 2 })
    const made = { conversation: t.agent, name: 'New', text: 'x', action: 'new' }
    const first = await asAda<ThingView>('write_on_shelf', made)
    expect((await asAda<ThingView>('write_on_shelf', made)).id).toBe(first.id)
    expect((await listed(t.agent)).length).toBe(2)
  })

  test('takes a save once when its answer was lost and another device wrote on it', async () => {
    const thing = await letter('')
    await asAda('write_on_shelf', { thing, was: '', text: 'Hello.' })
    const save = { thing, was: 'Hello.', text: 'Hello. See you on Saturday', action: 'lost' }
    await asAda('write_on_shelf', save)
    // The version the first save made leaves the history: the same person wrote on from it.
    const other = { was: save.text, text: `${save.text} at noon`, action: 'other' }
    await asAda('write_on_shelf', { thing, ...other })
    const again = await asAda<SavedTextView>('write_on_shelf', save)
    expect(again.text).toBe('Hello. See you on Saturday at noon')
  })

  test('loses no word of many saves at once', async () => {
    const thing = await letter('start')
    const was = 'start'
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        asAda('write_on_shelf', { thing, was, text: `start\nline${i}` }),
      ),
    )
    const { text } = await asAda<ThingContentView>('read_from_shelf', { thing })
    for (let i = 0; i < 12; i++) expect(text!.split('\n')).toContain(`line${i}`)
  })
})

describe('the history of a text', () => {
  test('says who wrote each version, and brings one back without losing the others', async () => {
    const thing = await letter('one')
    await asAda('write_on_shelf', { thing, was: 'one', text: 'two' })
    const { versions } = await asAda<{ versions: TextVersionView[] }>('list_text_versions', {
      thing,
    })
    expect(versions.map(({ version, by }) => [version, by.kind])).toEqual([
      [2, 'person'],
      [1, 'agent'],
    ])
    const back = await asAda<SavedTextView>('bring_back_text', { thing, version: 1 })
    expect(back).toMatchObject({ text: 'one', version: 3 })
    const old = await asAda<ThingContentView>('read_from_shelf', { thing, version: 2 })
    expect(old.text).toBe('two')
  })

  test('keeps few versions of what someone types, and every word they removed', async () => {
    const thing = await letter('')
    let was = ''
    for (const text of ['a', 'a b', 'a b c', 'a b c d', 'a d', 'a d e', 'a d e f']) {
      await asAda('write_on_shelf', { thing, was, text })
      was = text
    }
    const { versions } = await asAda<{ versions: TextVersionView[] }>('list_text_versions', {
      thing,
    })
    const texts = []
    for (const { version } of versions)
      texts.push((await asAda<ThingContentView>('read_from_shelf', { thing, version })).text)
    expect(texts).toEqual(['a d e f', 'a b c d', 'a', ''])
  })

  test('tells the Wicamarade what changed since it read', async () => {
    const thing = await letter('We meet on Monday.')
    await asAda('write_on_shelf', {
      thing,
      was: 'We meet on Monday.',
      text: 'We meet on Tuesday.',
    })
    const read = done(await asAgent(t.agent, 'read_from_shelf', { thing, since: 1 }))
    expect(read).toMatchObject({
      version: 2,
      changedBy: 'the person',
      changes: [{ removed: 'Monday', added: 'Tuesday' }],
    })
  })
})

describe('a passage', () => {
  test('changes only where it is exactly, once or everywhere', async () => {
    const thing = await letter('a b a')
    const edit = (input: object) => asAgent(t.agent, 'edit_on_shelf', { thing, ...input })
    expect(refused(await edit({ old: 'z', new: 'y' }))).toBe('InvalidRequest')
    expect(refused(await edit({ old: '', new: 'y' }))).toBe('InvalidRequest')
    expect(refused(await edit({ old: 'a', new: 'y' }))).toBe('InvalidRequest')
    done(await edit({ old: 'a', new: '$&', every: true }))
    expect((await asAda<ThingContentView>('read_from_shelf', { thing })).text).toBe('$& b $&')
  })

  test('commented on is the one that changes, among the same words elsewhere', async () => {
    const thing = await letter('Come.\n\nCome.\n\nBring a chair.')
    const now = async () => (await asAda<ThingContentView>('read_from_shelf', { thing })).text
    const save = async (was: string, text: string) => asAda('write_on_shelf', { thing, was, text })
    // The second "Come." of the first version.
    const ref = passageIn((await now())!, { start: 7, end: 12 }, { thing, name: 'L', version: 1 })!
    const edit = (input: object) =>
      asAgent(t.agent, 'edit_on_shelf', { thing, old: 'Come.', place: placeWritten(ref), ...input })
    // The person goes on writing: another one comes above, version after version.
    let text = (await now())!
    for (const more of ['Hello.\n\n', 'Come.\n\n']) {
      await save(text, more + text)
      text = more + text
    }
    done(await edit({ new: 'Come early.' }))
    expect(await now()).toBe('Come.\n\nHello.\n\nCome.\n\nCome early.\n\nBring a chair.')
    // It says something else now: the same words elsewhere are not it.
    expect(refused(await edit({ new: 'No.' }))).toBe('InvalidRequest')
    // What is no place is as if none was given.
    expect(refused(await edit({ new: 'No.', place: 'second' }))).toBe('InvalidRequest')
    expect(await now()).toContain('Come early.')
  })
})

describe('the shelf', () => {
  test('shows a Wicamarade which text the person has open', async () => {
    const thing = await letter()
    done(await asAgent(t.agent, 'write_on_shelf', { name: 'List', text: 'Milk' }))
    await asAda('open_on_shelf', { conversation: t.agent, thing })
    const { things } = done(await asAgent(t.agent, 'list_shelf', {})) as unknown as {
      things: { name: string; open?: true }[]
    }
    expect(things.map(({ name, open }) => [name, open])).toEqual([
      ['Letter', true],
      ['List', undefined],
    ])
    await asAda('open_on_shelf', { conversation: t.agent })
    expect((await listed(t.agent)).some(({ open }) => open)).toBe(false)
    // It is found by what it holds as well as by its name.
    expect((await listed(t.agent, { search: 'milk' })).map(({ name }) => name)).toEqual(['List'])
  })

  test('has folders, which leave and come back with what they hold', async () => {
    const thing = await letter()
    const folder = await asAda<ThingView>('make_shelf_folder', {
      conversation: t.agent,
      name: 'Party',
      things: [thing],
    })
    const held = done(await asAgent(t.agent, 'read_from_shelf', { thing: folder.id }))
    expect((held.holds as { name: string }[]).map(({ name }) => name)).toEqual(['Letter'])
    await asAda('take_off_shelf', { thing: folder.id })
    expect(await listed(t.agent)).toEqual([])
    expect((await listed(t.agent, { taken_off: true })).length).toBe(2)
    await asAda('put_back_on_shelf', { thing: folder.id })
    expect((await listed(t.agent)).find(({ id }) => id === thing)?.folder).toBe(folder.id)
    await asAda('move_on_shelf', { conversation: t.agent, things: [thing] })
    await asAda('erase_from_shelf', { thing: folder.id })
    expect((await listed(t.agent)).map(({ id }) => id)).toEqual([thing])
    // A folder never goes in another one, nor a thing in what is no folder.
    const other = await asAda<ThingView>('make_shelf_folder', { conversation: t.agent, name: 'B' })
    for (const input of [
      { things: [other.id], folder: other.id },
      { things: [thing], folder: thing },
      { things: [thing], folder: 'nothing' },
    ])
      expect(
        await t.wica.services.byPerson(ada, 'move_on_shelf', { conversation: t.agent, ...input }),
      ).toBeInstanceOf(Refusal)
  })

  test('erases what has been off for 30 days, and nothing sooner', async () => {
    const thing = await letter()
    await asAda('take_off_shelf', { thing })
    t.later(OFF_MS / 60_000 - 10)
    await t.wica.agents.tick()
    expect((await listed(t.agent, { taken_off: true })).length).toBe(1)
    t.later(20)
    await t.wica.agents.tick()
    expect((await listed(t.agent, { taken_off: true })).length).toBe(0)
    expect(t.read(['shelf_things', 'shelf_versions', 'shelf_saves'])).toEqual({
      shelf_things: '[]',
      shelf_saves: '[]',
      shelf_versions: '[]',
    })
  })

  test('goes with its conversation when that is erased', async () => {
    await letter('a secret word')
    const trashed = await t.wica.agents.trash('ada', t.agent)
    expect(trashed.ok).toBe(true)
    expect(refused(await asAgent(t.agent, 'write_on_shelf', { name: 'x', text: 'x' }))).not.toBe(
      'done',
    )
    await asAda('erase_conversation', { conversation: t.agent })
    const left = t.read(['shelf_things', 'shelf_versions', 'sync_entries', 'sync_changes'])
    expect(JSON.stringify(left)).not.toContain('a secret word')
  })
})

describe('who reaches a shelf', () => {
  test('is who sees the room: no other person, no other Wicamarade', async () => {
    const thing = await letter()
    const bob = asPerson('bob')
    for (const [service, input] of [
      ['list_shelf', { conversation: t.agent }],
      ['read_from_shelf', { thing }],
      ['write_on_shelf', { thing, was: '', text: 'x' }],
      ['write_on_shelf', { conversation: t.agent, name: 'x', text: 'x' }],
      ['edit_on_shelf', { thing, old: 'Dear', new: 'x' }],
      ['take_off_shelf', { thing }],
      ['erase_from_shelf', { thing }],
      ['open_on_shelf', { conversation: t.agent, thing }],
    ] as const) {
      const answer = await t.wica.services.byPerson(bob, service, input)
      expect([service, answer instanceof Refusal ? answer.error : answer]).toEqual([
        service,
        'conversation' in input ? 'UnknownConversation' : 'UnknownThing',
      ])
    }
    expect(refused(await asAgent(t.other, 'read_from_shelf', { thing }))).toBe('UnknownThing')
    expect(refused(await asAgent(t.other, 'list_shelf', { conversation: t.agent }))).toBe(
      'UnknownConversation',
    )
    const rights = agentStreamRights(t.wica.agents, t.ports.authorization)
    const reads = async (who: typeof ada) => rights.canRead(who, shelfStream(t.agent))
    expect(await reads(ada)).toEqual({ ok: true, value: true })
    expect(await reads(bob)).toEqual({ ok: true, value: false })
  })

  test('only reads it as a viewer of the organization of the room', async () => {
    t = await whole()
    await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'owner' })
    const made = await t.wica.agents.create('ada', { name: 'Minutes', organizationId: 'acme' })
    if (!made.ok) throw new Error('no agent')
    const room = made.value.id
    const { id: thing } = await asAda<ThingView>('write_on_shelf', {
      conversation: room,
      name: 'x',
      text: 'one',
    })
    await t.ports.orgs.setMember('acme', { personId: 'ada', role: 'viewer' })
    expect((await listed(room)).length).toBe(1)
    for (const [service, input] of [
      ['write_on_shelf', { thing, was: 'one', text: 'two' }],
      ['rename_on_shelf', { thing, name: 'y' }],
      ['take_off_shelf', { thing }],
      ['erase_from_shelf', { thing }],
      ['make_shelf_folder', { conversation: room, name: 'y' }],
    ] as const) {
      const answer = await t.wica.services.byPerson(ada, service, input)
      expect([service, (answer as Refusal).error]).toEqual([service, 'Forbidden'])
    }
  })

  test('is every Wicamarade of a channel, on the one shelf of the channel', async () => {
    t = await whole()
    const channel = await asAda<{ id: string }>('create_channel', {
      name: 'Meeting',
      agents: [t.agent, t.other],
    })
    const seat = (agent: string) => `${channel.id}:${agent}`
    const { id: thing } = done(
      await asAgent(seat(t.agent), 'write_on_shelf', { name: 'Plan', text: 'one' }),
    )
    done(await asAgent(seat(t.other), 'edit_on_shelf', { thing, old: 'one', new: 'two' }))
    // From its own conversation too, without asking the person.
    done(await asAgent(t.other, 'edit_on_shelf', { thing, old: 'two', new: 'three' }))
    const [plan] = await listed(channel.id)
    expect(plan).toMatchObject({ room: channel.id, by: { kind: 'agent', id: t.other } })
    await asAda('change_channel', { conversation: channel.id, remove: [t.other] })
    expect(refused(await asAgent(t.other, 'read_from_shelf', { thing }))).toBe('UnknownThing')
  })

  test('waits for the person before a Wicamarade erases, and names what goes', async () => {
    const thing = await letter()
    const outcome = await asAgent(t.agent, 'erase_from_shelf', { thing })
    expect(outcome.type).toBe('waiting')
    expect((await listed(t.agent)).length).toBe(1)
    const waiting = await asAda<{ requests: { names?: Record<string, string> }[] }>(
      'list_requests',
      {},
    )
    expect(JSON.stringify(waiting)).toContain('Letter')
  })
})

const say = async (text: string) => {
  await asAda('send_to_conversation', {
    conversation: t.agent,
    parts: [{ type: 'text', text }],
  })
  await t.settle()
}

const shows = async () => {
  t = await whole({
    script: (request) => {
      const last = JSON.stringify(request.view.at(-1))
      if (last.includes('SHOW'))
        return callTool('shown', 'show_page', {
          html: '<title>Shopping &amp; more</title><p>List</p>',
          text: 'A list.',
          data: { done: [] },
        })
      if (last.includes('TICK'))
        return callTool('ticked', 'update_page', { page: 'shown', data: { done: ['milk'] } })
      return reply('Done.')
    },
  })
  await say('SHOW')
}

describe('a page', () => {
  test('is kept once from its call, follows its Wicamarade, and speaks to it', async () => {
    await shows()
    const kept = await asAda<ThingView>('keep_page_on_shelf', {
      conversation: t.agent,
      call: 'shown',
    })
    expect(kept).toMatchObject({ kind: 'page', name: 'Shopping & more', source: 'call:shown' })
    const again = await asAda<ThingView>('keep_page_on_shelf', {
      conversation: t.agent,
      call: 'shown',
    })
    expect(again.id).toBe(kept.id)
    await say('TICK')
    const read = await asAda<ThingContentView>('read_from_shelf', { thing: kept.id })
    expect(read.page?.data).toEqual({ done: ['milk'] })
    await asAda('send_from_kept_page', { thing: kept.id, text: 'Buy bread too', id: 'm1' })
    await t.settle()
    expect(JSON.stringify(t.model.requests.at(-1)?.view.at(-1))).toContain('Buy bread too')
    // Taken off, then kept again from the conversation, it is the same one.
    await asAda('take_off_shelf', { thing: kept.id })
    await asAda('keep_page_on_shelf', { conversation: t.agent, call: 'shown' })
    expect((await listed(t.agent)).map(({ id }) => id)).toEqual([kept.id])
  })

  test('is not kept when no page of a Wicamarade came with the call', async () => {
    await shows()
    const answer = await t.wica.services.byPerson(ada, 'keep_page_on_shelf', {
      conversation: t.agent,
      call: 'nothing',
    })
    expect((answer as Refusal).error).toBe('InvalidRequest')
  })
})

test('a quick question given to a Wicamarade brings its shelf', async () => {
  t = await whole()
  const { id: room } = await asAda<{ id: string }>('start_conversation', {
    parts: [{ type: 'text', text: 'Hi' }],
  })
  await t.settle()
  const text = await asAda<ThingView>('write_on_shelf', {
    conversation: room,
    name: 'x',
    text: 'y',
  })
  await asAda('make_shelf_folder', { conversation: room, name: 'F', things: [text.id] })
  const agent = await asAda<{ id: string }>('give_conversation_agent', {
    conversation: room,
    name: 'Zoe',
  })
  const things = await listed(agent.id)
  const folder = things.find(({ kind }) => kind === 'folder')
  expect(things.find(({ kind }) => kind === 'text')).toMatchObject({
    name: 'x',
    folder: folder?.id,
  })
})
