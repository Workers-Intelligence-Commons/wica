// The files change place while people use them (ADR 0080): every file stays readable whatever stops
// the change, and none is left in the place they left. The places are a folder and an S3 service on
// this computer.

import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { folderObjects } from '../../src/files/adapters/folder/store.ts'
import { s3Objects } from '../../src/files/adapters/s3/store.ts'
import { createFiles } from '../../src/files/files.ts'
import { createFileMoves, PLACE_GRACE_MS } from '../../src/files/moving.ts'
import { leaveWitness, sameBytes } from '../../src/files/proof.ts'
import type { ObjectStore, Places, StoredFile } from '../../src/files/port.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { fail } from '../../src/result.ts'
import { leftBehind, movingTo } from '../../src/settings/places.ts'
import {
  APART_HEARD_MS,
  HERE,
  type S3Setting,
  serversApart,
  SETTINGS_KEPT_MS,
  stopped,
} from '../../src/settings/port.ts'
import { sentence } from '../../src/told.ts'
import { createInstanceSettings } from '../../src/settings/settings.ts'
import { withCast } from '../../src/known-rows.ts'
import { databases } from '../storage.ts'
import { s3Server } from './s3-server.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(Bun.inspect(result.failure))
  return result.value
}

const closing: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

const COUNT = 7

/** A Wica with `COUNT` files in its folder, and a bucket they may go to. */
async function start() {
  const { db, close } = await withCast(databases, {
    people: ['ada', 'bob', 'guest:g'],
    rooms: { garden: 'ada', kitchen: 'bob', c: 'guest:g' },
  }).sqlite()
  const folder = await fs.mkdtemp(join(tmpdir(), 'wica-moving-'))
  const bucket = s3Server()
  closing.push(close, bucket.close, () => fs.rm(folder, { recursive: true, force: true }))
  const ports = sqlitePorts(db)
  let at = new Date('2026-12-20T10:00:00Z')
  const now = () => at
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now,
  })
  /** How many more files the bucket takes before it stops answering. */
  const room = { left: Number.POSITIVE_INFINITY }

  /** One server of this Wica: another one stands for the same after a restart. */
  function server(atOnce?: number, own: string = folder, name?: string) {
    const here = folderObjects({ folder: own, fs })
    const settings = createInstanceSettings({ store: ports.settings, secrets, now })
    const service = s3Objects(bucket.settings)
    const there: ObjectStore = {
      ...service,
      async put(key, body, size) {
        // The witness of a change is no file of anyone.
        if (key.startsWith('check-') || room.left-- > 0) return service.put(key, body, size)
        await body.cancel()
        return fail({ _tag: 'StorageUnavailable', cause: 'the network was cut' })
      },
    }
    const places: Places = {
      current: () => settings.current().files.use,
      at: (place) =>
        place === HERE ? here : settings.current().files.services[place] ? there : null,
    }
    /** Begins a change as the service of the administrators does, once it proved the place. */
    const begin = async (place: string, target: ObjectStore, bucketAt?: S3Setting) => {
      const witness = value(await leaveWitness(target))
      let begun = false
      const kept = await settings.change('files', (it) => {
        const next = movingTo(it, place, now(), witness, bucketAt)
        begun = next !== undefined
        return next
      })
      if (!begun || !kept.ok) value(await target.remove(witness))
      return kept
    }
    const moves = createFileMoves({
      places,
      records: ports.files,
      settings,
      now,
      ...(atOnce === undefined ? {} : { atOnce }),
      ...(name === undefined ? {} : { server: name }),
    })
    return {
      settings,
      files: createFiles({
        places,
        records: ports.files,
        now,
        maxBytes: () => 1_000_000,
        apart: () => moves.apart(),
      }),
      moves,
      here,
      there,
      toBucket: () => begin('bucket', there, { ...bucket.settings, region: 'eu-test-1' }),
      toHere: () => begin(HERE, here),
    }
  }
  const send = (on: ReturnType<typeof server>, text: string) =>
    on.files.add(
      {
        person: 'ada',
        conversationId: 'garden',
        origin: 'person',
        name: `${text}.txt`,
        mediaType: 'text/plain',
        size: text.length,
      },
      new Blob([text]).stream(),
    )
  const add = async (on: ReturnType<typeof server>, text: string) => value(await send(on, text))
  const first = server()
  const files: StoredFile[] = []
  for (let n = 0; n < COUNT; n++) files.push(await add(first, `file ${n}`))
  /** What a person reads of each file now, through `on`. */
  const read = async (on: ReturnType<typeof server>) => {
    const texts: (string | null)[] = []
    for (const { id } of files) {
      const found = value(await on.files.find(id))
      const bytes = found && value(await on.files.open(found))
      texts.push(bytes && (await new Response(bytes).text()))
    }
    return texts
  }
  return {
    server,
    /** A server whose folder no other one sees. */
    async apart(name?: string) {
      const own = await fs.mkdtemp(join(tmpdir(), 'wica-moving-'))
      closing.push(() => fs.rm(own, { recursive: true, force: true }))
      return server(undefined, own, name)
    },
    records: ports.files,
    now,
    first,
    files,
    add,
    send,
    room,
    /** The files the bucket holds, without the mark by which a server tells the bucket. */
    get bucket() {
      return new Map([...bucket.objects].filter(([key]) => !key.startsWith('check-')))
    },
    objects: bucket.objects,
    inFolder: async () =>
      (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter((it) =>
        it.isFile(),
      ).length,
    read,
    whole: files.map((_, n) => `file ${n}`),
    later: (ms: number) => void (at = new Date(at.getTime() + ms)),
  }
}

/** Does all that is left of a change of place, as the timer of a server does. */
async function finish(t: Awaited<ReturnType<typeof start>>, on: ReturnType<typeof t.server>) {
  for (let turn = 0; turn < 50; turn++) {
    await on.settings.refresh()
    if (!value(await on.moves.step())) return
    t.later(PLACE_GRACE_MS / 2)
  }
  throw new Error('the change of place never ends')
}

test('the files go to the bucket, where new ones follow, and none stays in the folder', async () => {
  const t = await start()
  value(await t.first.toBucket())
  await finish(t, t.first)
  expect(t.first.settings.current().files).toMatchObject({ use: 'bucket', next: null, former: [] })
  expect(await t.read(t.first)).toEqual(t.whole)
  await t.add(t.first, 'new')
  expect(t.bucket.size).toBe(COUNT + 1)
  expect(await t.inFolder()).toBe(0)
  // And back, which forgets the service and its keys.
  value(await t.first.toHere())
  await finish(t, t.first)
  expect(await t.read(t.first)).toEqual(t.whole)
  expect(t.objects.size).toBe(0)
  // Beside the files, the mark by which a server tells the folder.
  expect(await t.inFolder()).toBe(COUNT + 2)
  expect(t.first.settings.current().files.services).toEqual({})
})

test('a copy cut midway keeps every file readable, and another server finishes it', async () => {
  const t = await start()
  t.room.left = 3
  value(await t.first.toBucket())
  t.later(SETTINGS_KEPT_MS)
  expect((await t.first.moves.step()).ok).toBe(false)
  expect(t.bucket.size).toBe(3)
  // The place in use is still the folder, and the administrators read why it stopped.
  expect(t.first.settings.current().files).toMatchObject({ use: HERE, next: 'bucket' })
  expect(t.first.settings.current().files.problem).toContain('the network was cut')
  expect(await t.read(t.first)).toEqual(t.whole)

  const restarted = t.server()
  await restarted.settings.refresh()
  expect(await t.read(restarted)).toEqual(t.whole)
  t.room.left = Number.POSITIVE_INFINITY
  await finish(t, restarted)
  expect(await t.read(restarted)).toEqual(t.whole)
  expect(restarted.settings.current().files).toMatchObject({ use: 'bucket', problem: null })
  expect(await t.inFolder()).toBe(0)
  expect(t.bucket.size).toBe(COUNT)
})

test('at every step of a change, both servers read every file and keep new ones', async () => {
  const t = await start()
  const [a, b] = [t.server(2), t.server(2)]
  await a.settings.refresh()
  await b.settings.refresh()
  value(await a.toBucket())
  const extra: StoredFile[] = []
  for (let turn = 0; ; turn++) {
    const [left] = [value(await a.moves.step()), value(await b.moves.step())]
    // The other server reads the settings later, as late as they are kept.
    if (turn % 2 === 0) extra.push(await t.add(turn % 4 === 0 ? a : b, `during ${turn}`))
    expect(await t.read(a)).toEqual(t.whole)
    expect(await t.read(b)).toEqual(t.whole)
    if (!left && turn > 0) break
    if (turn > 100) throw new Error('the change of place never ends')
    t.later(SETTINGS_KEPT_MS)
    await a.settings.refresh()
    await b.settings.refresh()
  }
  expect(t.bucket.size).toBe(COUNT + extra.length)
  expect(await t.inFolder()).toBe(0)
  for (const { id, name } of extra) {
    const found = value(await b.files.find(id))
    const bytes = found && value(await b.files.open(found))
    expect(bytes && `${await new Response(bytes).text()}.txt`).toBe(name)
  }
})

test('a change given up midway takes the copies back, and the files stay where they were', async () => {
  const t = await start()
  t.room.left = 4
  value(await t.first.toBucket())
  await t.first.moves.step()
  value(await t.first.settings.change('files', (it) => stopped(it, new Date(0))))
  await finish(t, t.first)
  expect(t.first.settings.current().files).toMatchObject({ use: HERE, next: null, former: [] })
  expect(t.bucket.size).toBe(0)
  expect(await t.read(t.first)).toEqual(t.whole)
})

test('a file erased while the files change place is gone from both', async () => {
  const t = await start()
  t.room.left = 4
  value(await t.first.toBucket())
  await t.first.moves.step()
  value(await t.first.files.forget(['garden']))
  expect(t.bucket.size).toBe(0)
  expect(await t.inFolder()).toBe(0)
})

test('a server that does not have the files never says that they are copied', async () => {
  const t = await start()
  const other = await t.apart()
  await other.settings.refresh()
  value(await other.toBucket())
  for (let turn = 0; turn < 6; turn++) {
    value(await other.moves.step())
    t.later(PLACE_GRACE_MS / 2)
    await other.settings.refresh()
  }
  expect(other.settings.current().files).toMatchObject({ use: HERE, next: 'bucket' })
  expect(value(await t.records.held('bucket')).whole).toBe(0)
  // The server that has them goes on, and the change ends with every file there.
  await finish(t, t.first)
  expect(t.bucket.size).toBe(COUNT)
  expect(await t.read(t.first)).toEqual(t.whole)
})

test('an upload that failed does not hold back the end of a change', async () => {
  const t = await start()
  const cut = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull: (controller) => controller.error(new Error('the sender is gone')),
  })
  const failed = await t.first.files.add(
    {
      person: 'ada',
      conversationId: 'garden',
      origin: 'person',
      name: 'cut.txt',
      mediaType: 'text/plain',
      size: 10,
    },
    cut,
  )
  expect(failed.ok).toBe(false)
  value(await t.first.toBucket())
  await finish(t, t.first)
  expect(t.first.settings.current().files).toMatchObject({ use: 'bucket', former: [] })
})

test('a file found nowhere is told, and an administrator goes on without it or gets it back', async () => {
  const t = await start()
  const lost = t.files[2]!.id
  value(await t.first.here.remove(lost))
  value(await t.first.toBucket())
  const turns = async (count: number) => {
    for (let turn = 0; turn < count; turn++) {
      await t.first.settings.refresh()
      value(await t.first.moves.step())
      t.later(PLACE_GRACE_MS / 2)
    }
  }
  await turns(6)
  expect(t.first.settings.current().files).toMatchObject({ use: HERE, next: 'bucket', missing: 1 })
  expect(t.bucket.size).toBe(COUNT - 1)

  value(await t.first.settings.change('files', (it) => ({ ...it, without: true })))
  await turns(8)
  // The place it was in is kept, and only the files that were copied left it.
  expect(t.first.settings.current().files).toMatchObject({
    use: 'bucket',
    former: [HERE],
    missing: 1,
  })
  expect(await t.inFolder()).toBe(0)
  const without = t.whole.map((text, n) => (n === 2 ? null : text))
  expect(await t.read(t.first)).toEqual(without)
  // Forgetting the place loses it for good, so only that very number is accepted.
  expect(await t.first.moves.leave(0)).toEqual(fail({ _tag: 'HeldAlone', count: 1 }))

  value(await t.first.here.put(lost, new Blob(['file 2']).stream(), 6))
  await finish(t, t.first)
  expect(await t.read(t.first)).toEqual(t.whole)
  expect(t.first.settings.current().files).toMatchObject({ former: [], missing: 0 })
})

test('a former place that will never answer is forgotten with the files it holds alone', async () => {
  const t = await start()
  value(await t.first.here.remove(t.files[0]!.id))
  value(await t.first.toBucket())
  value(await t.first.settings.change('files', (it) => ({ ...it, without: true })))
  for (let turn = 0; turn < 8; turn++) {
    value(await t.first.moves.step())
    t.later(PLACE_GRACE_MS / 2)
  }
  value(await t.first.moves.leave(1))
  expect(t.first.settings.current().files).toMatchObject({ use: 'bucket', former: [], missing: 0 })
  expect(await t.read(t.first)).toEqual([null, ...t.whole.slice(1)])
  // The next change is not held back by it for ever: it is told again, as any other.
  expect(value(await t.first.moves.step())).toBe(false)
})

test('servers that do not share a folder give up keeping the files there', async () => {
  const t = await start()
  value(await t.first.toBucket())
  await finish(t, t.first)
  const other = await t.apart()
  value(await t.first.toHere())
  value(await t.first.moves.step())
  await other.settings.refresh()
  value(await other.moves.step())
  expect(other.settings.current().files).toMatchObject({ use: 'bucket', next: null })
  expect(other.settings.current().files.gaveUp).toContain('several servers')
  t.later(SETTINGS_KEPT_MS)
  await finish(t, t.first)
  expect(t.bucket.size).toBe(COUNT)
  expect(await t.read(other)).toEqual(t.whole)
  expect(await t.inFolder()).toBe(0)
})

test('a server that does not see the copies left leaves them to the one that does', async () => {
  const t = await start()
  value(await t.first.toBucket())
  await finish(t, t.first)
  const other = await t.apart()
  value(await t.first.toHere())
  t.later(SETTINGS_KEPT_MS)
  value(await t.first.moves.step())
  expect(await t.inFolder()).toBe(COUNT + 1)
  await other.settings.refresh()
  // It gives the change up, and is the first one to empty the folder, of which it sees another.
  for (let turn = 0; turn < 4; turn++) {
    value(await other.moves.step())
    t.later(PLACE_GRACE_MS / 2)
  }
  await finish(t, t.first)
  expect(await t.inFolder()).toBe(0)
  expect(await t.read(other)).toEqual(t.whole)
})

test('copies that no server finds any more do not hold the former place for ever', async () => {
  const t = await start()
  value(await t.first.toBucket())
  for (let turn = 0; t.first.settings.current().files.use === HERE; turn++) {
    value(await t.first.moves.step())
    t.later(PLACE_GRACE_MS / 2)
    if (turn > 10) throw new Error('the place never changes')
  }
  for (const { id } of t.files) value(await t.first.here.remove(id))
  await finish(t, t.first)
  expect(t.first.settings.current().files.former).toEqual([])
  expect(await t.read(t.first)).toEqual(t.whole)
})

test('two names of one bucket never empty it, even when the trial did not see it', async () => {
  const t = await start()
  value(await t.first.toBucket())
  await finish(t, t.first)
  const service = t.first.settings.current().files.services['bucket']!
  value(
    await t.first.settings.change('files', (it) =>
      movingTo(it, 'alias', new Date(0), null, service),
    ),
  )
  await finish(t, t.first)
  expect(t.first.settings.current().files).toMatchObject({ use: 'alias', former: [] })
  expect(t.objects.size).toBe(COUNT)
  expect(await t.read(t.first)).toEqual(t.whole)
})

test('a file the new place lost before the old one is emptied is copied there again', async () => {
  const t = await start()
  value(await t.first.toBucket())
  for (let turn = 0; t.first.settings.current().files.use === HERE; turn++) {
    value(await t.first.moves.step())
    t.later(PLACE_GRACE_MS / 2)
    if (turn > 10) throw new Error('the place never changes')
  }
  t.objects.delete(t.files[4]!.id)
  await finish(t, t.first)
  expect(await t.read(t.first)).toEqual(t.whole)
  expect(t.bucket.size).toBe(COUNT)
  expect(await t.inFolder()).toBe(0)
})

/** A body whose bytes come when a test says so. */
function held(text: string) {
  const { promise: gone, resolve: go } = Promise.withResolvers<void>()
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      await gone
      controller.enqueue(new TextEncoder().encode(text))
      controller.close()
    },
  })
  return { body, go }
}
const slow = {
  person: 'ada',
  conversationId: 'garden',
  origin: 'person',
  name: 'slow.txt',
  mediaType: 'text/plain',
  size: 4,
} as const

test('an upload that lasts longer than the change ends in the new place', async () => {
  const t = await start()
  const { body, go } = held('slow')
  const sending = t.first.files.add(slow, body)
  value(await t.first.toBucket())
  for (let turn = 0; turn < 8; turn++) {
    value(await t.first.moves.step())
    t.later(PLACE_GRACE_MS / 2)
  }
  expect(value(await t.first.moves.left(HERE))).toEqual({ alone: 0, arriving: 1 })
  go()
  const sent = value(await sending)
  await finish(t, t.first)
  const found = value(await t.first.files.find(sent.id))!
  expect(found.place).toBe('bucket')
  expect(await new Response(value(await t.first.files.open(found))).text()).toBe('slow')
  expect(await t.inFolder()).toBe(0)
})

test('whoever sends a file to a place that is forgotten is told, and nothing of it stays', async () => {
  const t = await start()
  const { body, go } = held('slow')
  const sending = t.first.files.add(slow, body)
  value(await t.first.toBucket())
  for (let turn = 0; turn < 8; turn++) {
    value(await t.first.moves.step())
    t.later(PLACE_GRACE_MS / 2)
  }
  value(await t.first.moves.leave(0))
  expect(t.first.settings.current().files.former).toEqual([])
  go()
  expect((await sending).ok).toBe(false)
  expect(await t.inFolder()).toBe(0)
  expect(await t.read(t.first)).toEqual(t.whole)
})

const stream = (...pieces: number[][]) =>
  new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(new Uint8Array(piece))
      controller.close()
    },
  })

test('two readings are the same only when every byte is, however they are cut', async () => {
  expect(await sameBytes(stream([1, 2, 3], [], [4]), stream([1], [2, 3, 4]))).toBe(true)
  expect(await sameBytes(stream(), stream([]))).toBe(true)
  expect(await sameBytes(stream([1, 2, 3]), stream([1, 2]))).toBe(false)
  expect(await sameBytes(stream([1, 2]), stream([1, 2, 3]))).toBe(false)
  expect(await sameBytes(stream([1, 9]), stream([1, 8]))).toBe(false)
})

/** The same numbers for the same seed, so that a run that fails can be played again. */
function numbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return Math.floor((state / 2 ** 32) * below)
  }
}

test('another server that writes first is nothing to say, and a failure is said in words', async () => {
  const t = await start()
  value(await t.first.toBucket())
  t.later(SETTINGS_KEPT_MS)
  value(await t.first.moves.step())
  t.later(PLACE_GRACE_MS)
  const second = t.server()
  await second.settings.refresh()
  await t.first.settings.refresh()
  // Both see at once that every file is there, and change place.
  const steps = await Promise.all([t.first.moves.step(), second.moves.step()])
  expect(steps.map(({ ok }) => ok)).toEqual([true, true])
  t.later(SETTINGS_KEPT_MS)
  await second.settings.refresh()
  expect(second.settings.current().files).toMatchObject({ use: 'bucket', problem: null })
  expect(sentence('The place', { _tag: 'SettingChanged' })).toBe('The place does not work.')
  expect(sentence('The place', { cause: { message: 'no room' } })).toContain('It said: no room.')
  expect(sentence('The place', undefined)).toBe('The place does not work.')
})

test('a server says that it lacks the files until it sees them, or is heard no more', async () => {
  const t = await start()
  const one = t.server(undefined, undefined, 'one')
  const own = await fs.mkdtemp(join(tmpdir(), 'wica-moving-'))
  closing.push(() => fs.rm(own, { recursive: true, force: true }))
  const two = t.server(undefined, own, 'two')
  // The one without the files looks first, and is not taken for the one that has them.
  await two.moves.look()
  expect(Object.keys(two.settings.current().files.marks)).toEqual([])
  await one.settings.refresh()
  await one.moves.look()
  t.later(SETTINGS_KEPT_MS)
  await two.settings.refresh()
  await two.moves.look()
  const said = () => serversApart(two.settings.current().files, t.now())
  expect(said()).toEqual([{ server: 'two', problem: null }])
  // It takes no file, which the others would never find.
  expect(await t.send(two, 'here only')).toEqual(fail({ _tag: 'FilesApart' }))
  await two.moves.look()
  expect(said()).toHaveLength(1)
  // A server that was removed for good is not told of for ever.
  t.later(APART_HEARD_MS)
  expect(said()).toEqual([])

  await two.moves.look()
  expect(said()).toHaveLength(1)
  // The folder is shared at last, and the server starts again.
  const restarted = t.server(undefined, undefined, 'two')
  await restarted.settings.refresh()
  await restarted.moves.look()
  expect(restarted.settings.current().files.apart).toEqual({})
  await t.add(restarted, 'kept')
})

test('a mark that went is left again by a server that has the files', async () => {
  const t = await start()
  const one = t.server(undefined, undefined, 'one')
  await one.moves.look()
  const before = one.settings.current().files.marks[HERE]!
  value(await one.here.remove(before))
  await one.moves.look()
  const { marks, apart } = one.settings.current().files
  expect(marks[HERE]).not.toBe(before)
  expect(value(await one.here.get(marks[HERE]!))).not.toBeNull()
  expect(apart).toEqual({})
})

for (const seed of Array.from({ length: 6 }, (_, n) => n + 1))
  test(`a service left and found again gives back every file it alone had (${seed})`, async () => {
    const t = await start()
    const next = numbers(seed)
    const servers = [t.server(3), t.server()]
    const there = new Map(t.files.map(({ id }, n) => [id, `file ${n}`]))
    let left = 0
    for (let turn = 0; turn < 60; turn++) {
      const work = Array.from({ length: 1 + next(3) }, async () => {
        const on = servers[next(2)]!
        await on.settings.refresh()
        const what = next(12)
        if (what <= 1) await on.toBucket()
        else if (what === 2) await on.toHere()
        else if (what === 3) {
          const kept = await on.settings.change('files', (it) => leftBehind(it, HERE, t.now()))
          if (kept.ok && kept.value.left.length > 0) left += 1
        } else if (what <= 5) {
          const text = `turn ${turn} ${crypto.randomUUID()}`
          // One sent while the service is left fails, and whoever sent it is told.
          const added = await on.files.add(
            { ...slow, name: `${turn}.txt`, size: text.length },
            new Blob([text]).stream(),
          )
          if (added.ok) there.set(added.value.id, text)
        } else if (what === 6) {
          const id = [...there.keys()][next(there.size)]!
          const found = value(await on.files.find(id))
          if (!found) return
          there.delete(id)
          await on.files.remove(found)
        } else await on.moves.step()
      })
      await Promise.all(work)
      t.later([0, 1000, 7000, 40_000, 70_000][next(5)]!)
    }
    const [first] = servers
    const settle = async () => {
      t.later(SETTINGS_KEPT_MS)
      await finish(t, first!)
    }
    await settle()
    // Back to the service, whatever happened before: a file it alone had is there again.
    value(await first!.toBucket())
    await settle()
    expect(left).toBeGreaterThan(0)
    for (const [id, text] of there) {
      const found = value(await first!.files.find(id))
      const bytes = found && value(await first!.files.open(found))
      expect([id, bytes && (await new Response(bytes).text())]).toEqual([id, text])
    }
    expect([...there.keys()].filter((id) => !t.bucket.has(id))).toEqual([])
  })

test('a lost file that is erased meanwhile is erased from the service once Wica is back there', async () => {
  const t = await start()
  value(await t.first.toBucket())
  await finish(t, t.first)
  value(await t.first.settings.change('files', (it) => leftBehind(it, HERE, t.now())))
  value(await t.first.moves.follow())
  const [erased, ...others] = t.files
  expect(value(await t.first.files.find(erased!.id))).toBeNull()
  value(await t.first.files.remove(value(await t.records.get(erased!.id))!))
  // Its name goes at once, and nothing fails while the service is away.
  expect(value(await t.records.get(erased!.id))).toMatchObject({ state: 'leaving', name: '' })
  t.later(2 * 86_400_000)
  value(await t.first.files.clear())
  expect(t.bucket.size).toBe(COUNT)
  value(await t.first.toBucket())
  await finish(t, t.first)
  value(await t.first.files.clear())
  expect(value(await t.records.get(erased!.id))).toBeNull()
  expect([...t.bucket.keys()].toSorted()).toEqual(others.map(({ id }) => id).toSorted())
})

for (const seed of Array.from({ length: 12 }, (_, n) => n + 1))
  test(`whatever two servers do at once, no file is lost and none is left behind (${seed})`, async () => {
    const t = await start()
    const next = numbers(seed)
    const servers = [t.server(3, undefined, 'one'), t.server(undefined, undefined, 'two')]
    /** The files that must be there, with their text. */
    const there = new Map(t.files.map(({ id }, n) => [id, `file ${n}`]))
    const reads = async () => {
      for (const on of servers) {
        await on.settings.refresh()
        for (const [id, text] of there) {
          const found = value(await on.files.find(id))
          const bytes = found && value(await on.files.open(found))
          expect([id, bytes && (await new Response(bytes).text())]).toEqual([id, text])
        }
      }
    }
    for (let turn = 0; turn < 60; turn++) {
      const work = Array.from({ length: 1 + next(3) }, async () => {
        const on = servers[next(2)]!
        await on.settings.refresh()
        const what = next(12)
        if (what === 0) await on.toBucket()
        else if (what === 1) await on.toHere()
        else if (what === 2)
          await on.settings.change('files', (it) =>
            next(2) === 0 ? stopped(it, t.now()) : undefined,
          )
        else if (what <= 4) {
          const text = `turn ${turn} ${crypto.randomUUID()}`
          there.set((await t.add(on, text)).id, text)
        } else if (what === 5) {
          const id = [...there.keys()][next(there.size)]!
          there.delete(id)
          const found = value(await on.files.find(id))
          if (found) value(await on.files.remove(found))
        } else await on.moves.step()
      })
      await Promise.all(work)
      await reads()
      // Every place works, so nothing is wrong, whichever server writes first.
      for (const on of servers)
        expect(on.settings.current().files).toMatchObject({ problem: null, apart: {} })
      t.later([0, 1000, 7000, 40_000, 70_000][next(5)]!)
    }
    // What the last turn began is known to every server.
    t.later(SETTINGS_KEPT_MS)
    await finish(t, servers[0]!)
    t.later(SETTINGS_KEPT_MS)
    await servers[1]!.settings.refresh()
    await reads()
    const { use, marks } = servers[0]!.settings.current().files
    expect([use, t.objects.size, await t.inFolder()]).toEqual(
      // Beside the files, the mark by which a server tells the place in use.
      use === HERE
        ? [use, 0, there.size + (marks[HERE] === undefined ? 0 : 1)]
        : [use, there.size + 1, 0],
    )
  })
