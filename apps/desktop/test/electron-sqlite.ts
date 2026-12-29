// The databases of the application for the suites of the stores: its own driver over the SQLite of
// Electron, which runs in its own process while the suites run on Bun.

import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, openSync, readSync, rmSync, writeSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OpenDatabase, SqliteSyncDatabase } from '../../../packages/core/src/storage.ts'
import { migrateDatabase, nodeDatabase, type NodeSqlite } from '../src/engine/database.ts'

const migrations = fileURLToPath(
  new URL('../../../packages/core/migrations/sqlite', import.meta.url),
)

type Packed = null | string | number | { b?: string; o?: [string, Packed][]; i?: string } | Packed[]

const unpack = (value: Packed): unknown => {
  if (Array.isArray(value)) return value.map(unpack)
  if (value === null || typeof value !== 'object') return value
  if (value.b !== undefined) return new Uint8Array(Buffer.from(value.b, 'base64'))
  if (value.i !== undefined) return BigInt(value.i)
  return Object.fromEntries((value.o ?? []).map(([key, it]) => [key, unpack(it)]))
}
const pack = (value: unknown) =>
  value instanceof Uint8Array ? { b: Buffer.from(value).toString('base64') } : value

/** One Electron, which answers one request at a time while this process waits for it. */
function host(folder: string) {
  const electron = createRequire(import.meta.url)('electron') as unknown as string
  const [to, from] = [join(folder, 'to'), join(folder, 'from')]
  execFileSync('mkfifo', [to, from])
  const child = spawn(
    electron,
    [fileURLToPath(new URL('./sqlite-host.mjs', import.meta.url)), to, from],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'inherit'] },
  )
  child.unref()
  const output = openSync(to, 'w')
  const input = openSync(from, 'r')
  const chunk = Buffer.alloc(1 << 20)
  let held = Buffer.alloc(0)
  return (...request: unknown[]): unknown => {
    const line = Buffer.from(`${JSON.stringify(request)}\n`)
    for (let at = 0; at < line.length;) at += writeSync(output, line, at)
    while (!held.includes(10)) {
      const read = readSync(input, chunk)
      if (read === 0) throw new Error('Electron stopped')
      held = Buffer.concat([held, chunk.subarray(0, read)])
    }
    const end = held.indexOf(10)
    const answer = JSON.parse(held.subarray(0, end).toString()) as { v?: Packed; e?: string }
    held = held.subarray(end + 1)
    if (answer.e !== undefined) throw Object.assign(new Error(answer.e), answer)
    return unpack(answer.v ?? null) ?? undefined
  }
}

let shared: { ask: ReturnType<typeof host>; folder: string; made: number } | null = null

function start() {
  const folder = mkdtempSync(join(tmpdir(), 'wica-sqlite-'))
  process.once('exit', () => rmSync(folder, { recursive: true, force: true }))
  const started = { ask: host(folder), folder, made: 0 }
  const id = started.ask('open', join(folder, 'migrated'))
  migrateDatabase(remote(started.ask, id), migrations)
  started.ask('close', id)
  return started
}

const remote = (ask: ReturnType<typeof host>, id: unknown): NodeSqlite => ({
  exec: (sql) => void ask('exec', id, sql),
  prepare(sql) {
    const statement = ask('prepare', id, sql)
    let arrays = false
    const run =
      (how: string) =>
      (...params: unknown[]) =>
        ask('ask', statement, how, arrays, params.map(pack))
    return {
      setReturnArrays: (on) => void (arrays = on),
      run: run('run'),
      all: run('all') as never,
      get: run('get'),
    }
  },
})

/** A new database, migrated, in the SQLite of Electron. */
export async function openSqlite(): Promise<OpenDatabase<SqliteSyncDatabase>> {
  shared ??= start()
  const { ask, folder } = shared
  const path = join(folder, `test-${++shared.made}`)
  copyFileSync(join(folder, 'migrated'), path)
  const id = ask('open', path)
  const sqlite = remote(ask, id)
  sqlite.exec('PRAGMA synchronous = OFF; PRAGMA foreign_keys = ON')
  return {
    db: nodeDatabase(sqlite),
    close: async () => {
      ask('close', id)
      rmSync(path, { force: true })
    },
  }
}
