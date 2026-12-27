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
import type { ObjectStore, Places, StoredFile } from '../../src/files/port.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { fail } from '../../src/result.ts'
import { movingTo, stopped } from '../../src/settings/places.ts'
import { HERE } from '../../src/settings/port.ts'
import { createInstanceSettings, SETTINGS_KEPT_MS } from '../../src/settings/settings.ts'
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
  const { db, close } = await databases.sqlite()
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
  const here = folderObjects({ folder, fs })

  /** One server of this Wica: another one stands for the same after a restart. */
  function server(atOnce?: number) {
    const settings = createInstanceSettings({ store: ports.settings, secrets, now })
    const service = s3Objects(bucket.settings)
    const there: ObjectStore = {
      ...service,
      async put(key, body, size) {
        if (room.left-- > 0) return service.put(key, body, size)
        await body.cancel()
        return fail({ _tag: 'StorageUnavailable', cause: 'the network was cut' })
      },
    }
    const places: Places = {
      current: () => settings.current().files.use,
      at: (place) =>
        place === HERE ? here : settings.current().files.services[place] ? there : null,
    }
    return {
      settings,
      files: createFiles({ places, records: ports.files, now, maxBytes: () => 1_000_000 }),
      moves: createFileMoves({
        places,
        records: ports.files,
        settings,
        now,
        ...(atOnce === undefined ? {} : { atOnce }),
      }),
      toBucket: () =>
        settings.change('files', (it) =>
          movingTo(it, 'bucket', now(), { ...bucket.settings, region: 'eu-test-1' }),
        ),
      toHere: () => settings.change('files', (it) => movingTo(it, HERE, now())),
    }
  }
  const add = async (on: ReturnType<typeof server>, text: string) =>
    value(
      await on.files.add(
        {
          person: 'ada',
          conversationId: 'garden',
          origin: 'person',
          name: `${text}.txt`,
          mediaType: 'text/plain',
          size: text.length,
        },
        new Blob([text]).stream(),
      ),
    )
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
    first,
    files,
    add,
    room,
    bucket: bucket.objects,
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
  expect(t.bucket.size).toBe(0)
  expect(await t.inFolder()).toBe(COUNT + 1)
  expect(t.first.settings.current().files.services).toEqual({})
})

test('a copy cut midway keeps every file readable, and another server finishes it', async () => {
  const t = await start()
  t.room.left = 3
  value(await t.first.toBucket())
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
