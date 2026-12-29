// The database of the Wica on this computer, opened by the application: one that the command line of
// an earlier version made keeps everything, with a copy of it before, and one program holds it.

import { Database } from 'bun:sqlite'
import { afterEach, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../src/engine/database.ts'
import { migrations } from './fixtures.ts'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup()
})

function folder() {
  const path = mkdtempSync(join(tmpdir(), 'wica-database-'))
  cleanups.push(() => rmSync(path, { recursive: true, force: true }))
  return path
}

/** The migrations without the last `n`, as an earlier version had them. */
function earlier(n: number) {
  const older = join(folder(), 'migrations')
  cpSync(migrations, older, { recursive: true })
  const journal = join(older, 'meta', '_journal.json')
  const read = JSON.parse(readFileSync(journal, 'utf8')) as { entries: unknown[] }
  writeFileSync(journal, JSON.stringify({ ...read, entries: read.entries.slice(0, -n) }))
  return older
}

const program = new URL('./earlier-wica.ts', import.meta.url).pathname

/** An earlier version that holds the database at `path`, and the way to stop it. */
async function running(path: string, shape: string) {
  const child = Bun.spawn(['bun', program, path, shape], { stdin: 'pipe', stdout: 'pipe' })
  cleanups.push(() => child.kill())
  const { value } = await child.stdout.getReader().read()
  if (new TextDecoder().decode(value).trim() !== 'ready') throw new Error('it did not start')
  return async () => {
    await child.stdin.end()
    expect(await child.exited).toBe(0)
  }
}
/** A database an earlier version left at `path`. */
const made = async (path: string, shape: string) => (await running(path, shape))()

const word = (path: string) => {
  const sqlite = new Database(path, { readonly: true })
  try {
    return sqlite.query('select word from kept').get()
  } finally {
    sqlite.close()
  }
}

test('one of an earlier version keeps everything, and a copy of it opens again', async () => {
  const at = folder()
  const path = join(at, 'wica.sqlite')
  const copies = join(at, 'copies')
  const older = earlier(2)
  await made(path, older)
  const opened = await openDatabase({ path, migrations, copies })
  if (!opened.ok) throw new Error(opened.failure._tag)
  const { copy } = opened.value
  expect(opened.value.fresh).toBe(false)
  opened.value.close()
  expect(word(path)).toEqual({ word: 'hello again' })
  // The copy is the database before the change, whole: the earlier version opens it.
  if (copy === null) throw new Error('no copy was made')
  expect(word(copy)).toEqual({ word: 'hello again' })
  const back = await openDatabase({ path: copy, migrations: older, copies: join(at, 'other') })
  expect(back.ok).toBe(true)
  if (back.ok) back.value.close()

  // Nothing changes the next time: no copy is made again.
  const again = await openDatabase({ path, migrations, copies })
  if (!again.ok) throw new Error(again.failure._tag)
  expect(again.value.copy).toBeNull()
  again.value.close()
  expect(readdirSync(copies).filter((name) => name.endsWith('.sqlite'))).toHaveLength(1)
})

test('one that this version already knows is copied before the application first opens it', async () => {
  const at = folder()
  const path = join(at, 'wica.sqlite')
  await made(path, migrations)
  const opened = await openDatabase({ path, migrations, copies: join(at, 'copies') })
  if (!opened.ok) throw new Error(opened.failure._tag)
  opened.value.close()
  expect(word(opened.value.copy ?? '')).toEqual({ word: 'hello again' })
})

test('is held by one program: the other one is told, and neither harms it', async () => {
  const at = folder()
  const path = join(at, 'wica.sqlite')
  const stop = await running(path, migrations)
  const options = { path, migrations, copies: join(at, 'copies') }
  expect(await openDatabase(options)).toEqual({ ok: false, failure: { _tag: 'DatabaseInUse' } })
  await stop()
  const opened = await openDatabase(options)
  if (!opened.ok) throw new Error(opened.failure._tag)
  expect(() => word(path)).toThrow('locked')
  opened.value.close()
}, 20_000)

test('one that a later version wrote is left as it is', async () => {
  const at = folder()
  const path = join(at, 'wica.sqlite')
  await made(path, migrations)
  const copies = join(at, 'copies')
  expect(await openDatabase({ path, migrations: earlier(1), copies })).toEqual({
    ok: false,
    failure: { _tag: 'DatabaseNewer' },
  })
  expect(word(path)).toEqual({ word: 'hello again' })
})

test('nothing changes when the copy cannot be written', async () => {
  const at = folder()
  const path = join(at, 'wica.sqlite')
  const older = earlier(2)
  await made(path, older)
  // A file stands where the folder of the copies would be.
  const copies = join(at, 'copies')
  writeFileSync(copies, '')
  const refused = await openDatabase({ path, migrations, copies })
  expect(refused.ok ? null : refused.failure._tag).toBe('CopyFailed')
  const read = new Database(path, { readonly: true })
  const { n } = read.query('select count(*) as n from __drizzle_migrations').get() as { n: number }
  read.close()
  const entries = JSON.parse(readFileSync(join(older, 'meta', '_journal.json'), 'utf8')).entries
  expect(n).toBe(entries.length)
})
