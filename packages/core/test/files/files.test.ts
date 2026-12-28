// The bytes of a file and its record stay together whatever stops half-way (ADR 0072).

import { afterEach, describe, expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { scriptedModel } from '@workers-intelligence-commons/testing'
import { Effect, Stream } from 'effect'
import { MODEL_FILE_BYTES, withFiles } from '../../src/agents/files.ts'
import { agentsFixture } from '../agents/fixture.ts'
import { createFiles, UNSETTLED_MS } from '../../src/files/files.ts'
import type { Files, StoredFile } from '../../src/files/port.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { fail, ok } from '../../src/result.ts'
import { memoryFiles, onePlace } from '../fixtures/memory-files.ts'
import { knowing, withCast } from '../../src/known-rows.ts'
import { databases } from '../storage.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(Bun.inspect(result.failure))
  return result.value
}

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

async function start() {
  const { db, close } = await withCast(databases, {
    people: ['ada', 'bob', 'guest:g'],
    rooms: { garden: 'ada', kitchen: 'bob', c: 'guest:g', gone: 'ada' },
  }).sqlite()
  closing.push(close)
  const records = sqlitePorts(db).files
  const store = memoryFiles(1000)
  let at = new Date('2026-12-20T10:00:00Z')
  const now = () => at
  return {
    records,
    store,
    files: createFiles({ ...store, records, now }),
    of: (person: string) => createFiles({ ...store, records, now, person }),
    later: (ms: number) => void (at = new Date(at.getTime() + ms)),
    /** The files something still names or holds, on either side. */
    left: async () => {
      const kept = value(
        await records.due({
          states: ['arriving', 'waiting', 'kept', 'leaving'],
          before: new Date(at.getTime() + 1),
          after: '',
          limit: 100,
        }),
      )
      return { records: kept.map((file) => file.id), objects: [...store.held.keys()].toSorted() }
    },
  }
}

const asked = { person: 'ada', conversationId: 'garden', mediaType: 'text/plain', name: 'a.txt' }
const add = (files: Files, text: string, change: Partial<StoredFile> = {}) =>
  files.add({ ...asked, origin: 'person', size: text.length, ...change }, new Blob([text]).stream())
const text = async (files: Files, file: StoredFile) => {
  const opened = value(await files.open(file))
  return opened && new Response(opened).text()
}
const NOTHING = { records: [], objects: [] }

describe('an upload', () => {
  test('is kept whole, under a name that is no path', async () => {
    const { files } = await start()
    const file = value(await add(files, 'hello', { name: '../../etc/\r\npasswd' }))
    expect(file.name).not.toMatch(/[/\r\n]/u)
    expect(value(await files.find(file.id))).toEqual(file)
    expect(await text(files, file)).toBe('hello')
    expect(value(await files.of(['garden']))).toEqual([file])
  })

  test('keeps its extension under a name that every system can write', async () => {
    const { files } = await start()
    for (const name of [`${'計画'.repeat(80)}.txt`, `${'🦀'.repeat(120)}.txt`]) {
      const file = value(await add(files, 'hello', { name }))
      expect(file.name).toEndWith('.txt')
      expect(name).toStartWith(file.name.slice(0, -4))
      // An export writes it as `<id>-<name>`, in the 255 bytes a file system allows.
      expect(Buffer.byteLength(`${file.id}-${file.name}`)).toBeLessThanOrEqual(255)
    }
  })

  test('of another size than it said, or too large, leaves no file', async () => {
    const t = await start()
    for (const size of [4, 6]) {
      const wrong = await add(t.files, 'hello', { size })
      expect(wrong).toEqual(fail({ _tag: 'WrongSize' }))
    }
    expect(await add(t.files, 'x'.repeat(1001))).toEqual(fail({ _tag: 'TooLarge', maxBytes: 1000 }))
    expect(value(await t.files.of(['garden']))).toEqual([])
    t.later(UNSETTLED_MS + 1)
    value(await t.files.clear())
    expect(await t.left()).toEqual(NOTHING)
  })

  test('cut by a server that stops is removed a day later, and not one that may still arrive', async () => {
    const t = await start()
    // The process died after the store took the bytes and before it said so.
    const record = {
      ...asked,
      origin: 'person',
      size: 4,
      state: 'arriving',
      place: 'here',
      copy: null,
    } as const
    const createdAt = new Date('2026-12-20T10:00:00Z')
    value(await t.records.insert({ ...record, id: 'cut', createdAt }))
    t.store.held.set('cut', new Uint8Array(4))
    expect(value(await t.files.find('cut'))).toBeNull()
    t.later(UNSETTLED_MS / 2)
    value(await t.files.clear())
    expect((await t.left()).records).toEqual(['cut'])
    t.later(UNSETTLED_MS)
    value(await t.files.clear())
    expect(await t.left()).toEqual(NOTHING)
  })

  test('passes on as fast as the store takes it, never held whole', async () => {
    const t = await start()
    let made = 0
    let taken = 0
    let ahead = 0
    const chunk = 100_000
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
        pull(controller) {
          if (made === 100) return controller.close()
          made++
          controller.enqueue(new Uint8Array(chunk))
        },
      },
      { highWaterMark: 0 },
    )
    const slow = createFiles({
      records: t.records,
      now: () => new Date(),
      maxBytes: () => 100 * chunk,
      places: onePlace({
        ...t.store.objects,
        async put(_key, sent) {
          const reader = sent.getReader()
          for (;;) {
            await Bun.sleep(0)
            if ((await reader.read()).done) return ok(undefined)
            taken++
            ahead = Math.max(ahead, made - taken)
          }
        },
      }),
    })
    value(await slow.add({ ...asked, origin: 'person', size: 100 * chunk }, body))
    expect(taken).toBe(100)
    expect(ahead).toBeLessThan(6)
  })
})

describe('a removal', () => {
  test('that the store refuses shows the file no more, and ends when it is asked again', async () => {
    const t = await start()
    const file = value(await add(t.files, 'hello'))
    t.store.broken.remove = true
    expect((await t.files.remove(file)).ok).toBe(false)
    expect(value(await t.files.find(file.id))).toBeNull()
    expect(value(await t.files.of(['garden']))).toEqual([])
    // What waits to be removed keeps no name.
    expect(value(await t.records.get(file.id))?.name).toBe('')
    t.store.broken.remove = false
    value(await t.files.forget(['garden']))
    expect((await t.left()).objects).toEqual([])
    // Its nameless record stays for a day, since the bytes of an upload may still arrive.
    t.later(UNSETTLED_MS + 1)
    value(await t.files.clear())
    expect(await t.left()).toEqual(NOTHING)
  })

  test('that nobody asks again is finished a day later', async () => {
    const t = await start()
    const file = value(await add(t.files, 'hello'))
    t.store.broken.remove = true
    await t.files.remove(file)
    t.later(UNSETTLED_MS + 1)
    expect((await t.files.clear()).ok).toBe(false)
    expect((await t.left()).records).toEqual([file.id])
    t.store.broken.remove = false
    value(await t.files.clear())
    expect(await t.left()).toEqual(NOTHING)
  })
})

describe('a file that has waited for a day', () => {
  test('is kept when its conversation holds it, and removed when nothing does', async () => {
    const t = await start()
    const named = value(await add(t.files, 'named', { origin: 'call' }))
    const unnamed = value(await add(t.files, 'unnamed', { origin: 'call' }))
    const brought = value(await add(t.files, 'brought'))
    const erased = value(await add(t.files, 'erased', { conversationId: 'gone' }))
    const naming = async (conversationId: string) =>
      ok({ exists: conversationId === 'garden', names: new Set([named.id]) })
    value(await t.files.settle(naming))
    expect((await t.left()).records).toHaveLength(4)
    t.later(UNSETTLED_MS + 1)
    const young = value(await add(t.files, 'young', { origin: 'call' }))
    value(await t.files.settle(naming))
    const kept = [named.id, brought.id, young.id].toSorted()
    expect(await t.left()).toEqual({ records: kept, objects: kept })
    expect(value(await t.files.find(erased.id)) ?? value(await t.files.find(unnamed.id))).toBeNull()
  })

  test('stays as it is while its conversation cannot be read', async () => {
    const t = await start()
    const file = value(await add(t.files, 'x', { origin: 'call' }))
    t.later(UNSETTLED_MS + 1)
    const settled = await t.files.settle(async () =>
      fail({ _tag: 'StorageUnavailable', cause: 'down' }),
    )
    expect(settled.ok).toBe(false)
    expect(value(await t.files.find(file.id))).not.toBeNull()
  })
})

test('a copy is one file however many times it is asked, even after it failed', async () => {
  const t = await start()
  const file = value(await add(t.files, 'hello'))
  const to = { conversationId: 'kitchen', person: 'bob' }
  t.store.broken.put = true
  expect((await t.files.copy(file, to)).ok).toBe(false)
  t.store.broken.put = false
  const copy = value(await t.files.copy(file, to))
  expect(value(await t.files.copy(file, to)).id).toBe(copy.id)
  expect(copy).toMatchObject({ ...to, name: 'a.txt', size: 5 })
  expect(value(await t.files.of(['kitchen']))).toHaveLength(1)
  value(await t.files.remove(file))
  expect(await text(t.files, copy)).toBe('hello')
})

test("the files of one person's server are that person's alone", async () => {
  const t = await start()
  const file = value(await add(t.files, 'hello'))
  const bobs = t.of('bob')
  expect(value(await bobs.find(file.id))).toBeNull()
  expect(value(await bobs.of(['garden']))).toEqual([])
  value(await bobs.forget(['garden']))
  t.later(UNSETTLED_MS + 1)
  value(await bobs.settle(async () => ok({ exists: false, names: new Set() })))
  expect(value(await t.files.find(file.id))).not.toBeNull()
  // Given to Bob, it leaves Ada's.
  value(await t.files.give(['garden'], 'bob'))
  value(await t.of('ada').forget(['garden']))
  expect(value(await bobs.find(file.id))?.person).toBe('bob')
})

test('a guest whose conversation could not be copied keeps its files, until the copy works', async () => {
  const store = memoryFiles()
  let broken = true
  const fx = await agentsFixture({
    script: () => [],
    files: (db, now) => createFiles({ ...store, records: sqlitePorts(db).files, now }),
    journal: (journal) => ({
      ...journal,
      read: (id) => journal.read(id),
      append: async (...sent) => {
        if (broken) throw new Error('the database is down')
        await journal.append(...sent)
      },
    }),
  })
  closing.push(fx.close)
  // The copy says whose the room is now, before the guest's files follow it.
  await knowing(fx.db, { rooms: { c: 'ada' } })
  const files = fx.files as Files
  const file = value(
    await add(files, 'hello', { person: 'guest:g', conversationId: 'c', origin: 'call' }),
  )
  const thread = value(await fx.agents.startConversation('bob', 'As a guest'))
  const handed = [
    {
      conversation: { ...thread, id: 'c', owner: 'guest:g' },
      items: [
        {
          id: 'i',
          at: fx.clock.now.toISOString(),
          kind: 'tool_result' as const,
          callId: 'x',
          output: [
            {
              type: 'file' as const,
              uri: `wica-file:${file.id}`,
              mediaType: 'text/plain',
              sha256: '0',
            },
          ],
        },
      ],
    },
  ]
  expect((await fx.agents.receiveGuestConversations('ada', handed)).ok).toBe(false)
  // The settling of Ada's files would otherwise find a journal that names nothing.
  expect(value(await files.find(file.id))?.person).toBe('guest:g')
  broken = false
  value(await fx.agents.receiveGuestConversations('ada', handed))
  expect(value(await files.find(file.id))?.person).toBe('ada')
})

test('one call gives the model the latest files that fit, and says which it leaves out', async () => {
  const t = await start()
  const files = createFiles({
    ...t.store,
    records: t.records,
    now: () => new Date(),
    maxBytes: () => MODEL_FILE_BYTES,
  })
  const size = MODEL_FILE_BYTES / 2
  const outputs = []
  for (const letter of ['a', 'b', 'c']) {
    const { id } = value(await add(files, letter.repeat(size), { origin: 'call' }))
    outputs.push({ type: 'file', uri: `wica-file:${id}`, mediaType: 'image/png', sha256: '0' })
  }
  const requests: ModelRequest[] = []
  const model = withFiles(
    scriptedModel((request) => {
      requests.push(request)
      return [{ type: 'text', text: 'Seen.' }]
    }),
    'garden',
    files,
  )
  const view = outputs.map((part, i) => ({ kind: 'tool_result', callId: `${i}`, output: [part] }))
  await Effect.runPromise(Stream.runDrain(model.stream({ view, tools: [] } as never)))
  const got = requests[0]?.view.map((entry) => ('output' in entry ? entry.output[0] : null))
  expect(got?.map((part) => part?.type)).toEqual(['text', 'file', 'file'])
  expect(JSON.stringify(got?.[0])).toContain('It is not given to you')
  const last = got?.[2]?.type === 'file' ? got[2].uri : ''
  expect(atob(last.split(',')[1] ?? '')).toBe('c'.repeat(size))
})
