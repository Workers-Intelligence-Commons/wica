// The agents' storage in a Durable Object in Miniflare, for the conformance suites (ADR 0031):
// Wica's SQLite adapters run inside the object, over its own SQLite, and each call of a port
// reaches them as one request. Each storage the suites open is a new object, so a new database.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  JournalConflict,
  JournalFailed,
  type PromiseJournal,
} from '@workers-intelligence-commons/harness'
import { CAST, type Known } from '../../src/known-rows.ts'
import type { Miniflare } from 'miniflare'
import type { AgentStore } from '../../src/agents/port.ts'
import type { SaidStore } from '../../src/said/port.ts'
import type { SeenStore } from '../../src/seen/port.ts'
import type { ShelfStore } from '../../src/shelf/port.ts'
import type { SyncLog } from '../../src/sync/port.ts'
import { startMiniflare } from '../miniflare.ts'
import { type Answer, type Call, decode, encode } from './codec.ts'

const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Wica's SQLite migrations, in the shape Drizzle's Durable Object migrator reads. */
function migrations() {
  const root = folder('../../migrations/sqlite/')
  const journal = JSON.parse(readFileSync(`${root}meta/_journal.json`, 'utf8')) as {
    entries: { idx: number; tag: string }[]
  }
  const files: Record<string, string> = {}
  for (const entry of journal.entries)
    files[`m${String(entry.idx).padStart(4, '0')}`] = readFileSync(
      `${root}${entry.tag}.sql`,
      'utf8',
    )
  return { journal, migrations: files }
}

type Namespace = Awaited<ReturnType<Miniflare['getDurableObjectNamespace']>>

let started: Promise<Namespace> | undefined

/** Miniflare, once for the whole run, with the object bundled from its source. */
async function start(): Promise<Namespace> {
  const built = await Bun.build({
    entrypoints: [folder('./object.ts')],
    target: 'browser',
    format: 'esm',
    conditions: ['workerd', 'worker', 'browser'],
  })
  if (!built.success) throw new AggregateError(built.logs, 'the Durable Object did not build')
  const [output] = built.outputs
  if (!output) throw new Error('the Durable Object built to nothing')
  const source = `const MIGRATIONS = ${JSON.stringify(migrations())};\n${await output.text()}`
  const miniflare = startMiniflare({
    workers: [
      {
        config: {
          name: 'storage',
          compatibilityDate: '2026-01-01',
          compatibilityFlags: ['nodejs_compat'],
          manifest: {
            mainModule: 'object.js',
            modules: { 'object.js': { type: 'esm', contents: source } },
          },
          exports: { StorageObject: { type: 'durable-object', storage: 'sqlite' } },
          env: {
            STORAGE: { type: 'durable-object', worker: 'storage', exportName: 'StorageObject' },
          },
        },
      },
    ],
  })
  return miniflare.getDurableObjectNamespace('STORAGE')
}

/** Rebuilds what the object threw, as the classes the suites expect. */
function thrown(threw: Extract<Answer, { threw: unknown }>['threw']): Error {
  if (threw._tag === 'JournalConflict')
    return new JournalConflict({
      conversationId: threw['conversationId'] as string,
      expectedLast: threw['expectedLast'] as string | null,
    })
  if (threw._tag === 'JournalFailed') return new JournalFailed({ message: threw.message })
  return new Error(threw.message)
}

/** A port whose every method is `call`. */
function remote<T>(call: (method: string, args: unknown[]) => unknown): T {
  return new Proxy(
    {},
    {
      // Not a promise: `await` looks for `then`.
      get: (_, method) =>
        method === 'then' || typeof method !== 'string'
          ? undefined
          : (...args: unknown[]) => call(method, args),
    },
  ) as T
}

export type DurableAgentsStorage = {
  readonly store: AgentStore
  readonly journal: PromiseJournal
  readonly log: SyncLog
  readonly seen: SeenStore
  readonly said: SaidStore
  readonly shelf: ShelfStore
  /** Runs `write` on a log over a transaction of the object's database, then rolls it back. */
  readonly rolledBack: (write: (log: SyncLog) => Promise<unknown>) => Promise<void>
  readonly close: () => Promise<void>
}

/**
 * A new Durable Object's storage of agents: `changed` hears each stream a call woke, once the
 * call is over, as the object's own readers would. It holds `known` from the start.
 */
export async function openDurableAgents(
  changed: (stream: string) => Promise<void> = async () => {},
  known: Known = CAST,
): Promise<DurableAgentsStorage> {
  const namespace = await (started ??= start())
  const stub = namespace.get(namespace.idFromName(crypto.randomUUID()))
  const call = async (target: Call['target'], method: string, args: unknown[]) => {
    const response = await stub.fetch('https://storage.invalid/call', {
      method: 'POST',
      body: encode({ target, method, args } satisfies Call),
    })
    const answer = decode(await response.text()) as Answer
    for (const stream of answer.changed) await changed(stream)
    if ('threw' in answer) throw thrown(answer.threw)
    return answer.value
  }
  await call('known', '', [known])
  const port = <T>(target: Call['target']) =>
    remote<T>((method, args) => call(target, method, args))
  return {
    store: port<AgentStore>('store'),
    journal: port<PromiseJournal>('journal'),
    log: port<SyncLog>('log'),
    seen: port<SeenStore>('seen'),
    said: port<SaidStore>('said'),
    shelf: port<ShelfStore>('shelf'),
    async rolledBack(write) {
      // The writes are recorded, then made inside the object's transaction.
      const writes: [string, unknown[]][] = []
      await write(
        remote<SyncLog>((method, args) => {
          writes.push([method, args])
          return Promise.resolve({ ok: true, value: { head: 0 } })
        }),
      )
      await call('rolled-back', '', writes)
    },
    // Closing deletes the object's database, so each call after it fails as on a database gone.
    close: async () => void (await call('gone', '', [])),
  }
}
