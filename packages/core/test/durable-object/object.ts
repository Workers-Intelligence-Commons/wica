// The Durable Object the conformance suites run the agents' storage in, inside Miniflare: Wica's
// SQLite adapters over the object's own SQLite, through Drizzle's Durable Object driver, as
// Cloudflare runs them. Each request is one call of a port; the tests bundle this file.

import { drizzle } from 'drizzle-orm/durable-sqlite'
import { migrate } from 'drizzle-orm/durable-sqlite/migrator'
import { sqliteJournal } from '../../src/agents/adapters/sqlite/journal.ts'
import { sqliteAgentStore } from '../../src/agents/adapters/sqlite/store.ts'
import { saidStore } from '../../src/said/adapters/store.ts'
import { sqliteSeenStore } from '../../src/seen/adapters/sqlite/store.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { sqliteShelfStore } from '../../src/shelf/adapters/sqlite/store.ts'
import { type Known, knowing } from '../../src/known-rows.ts'
import type { SqliteSyncDatabase } from '../../src/storage.ts'
import type { SyncLog } from '../../src/sync/port.ts'
import { type Answer, type Call, decode, encode } from './codec.ts'

/** Wica's SQLite migrations, which the tests write before the bundle. */
declare const MIGRATIONS: Parameters<typeof migrate>[1]

type State = {
  readonly storage: Parameters<typeof drizzle>[0] & { deleteAll(): Promise<void> }
  blockConcurrencyWhile<T>(run: () => Promise<T>): Promise<T>
}

class Rollback extends Error {}

export class StorageObject {
  readonly #db: ReturnType<typeof drizzle>
  readonly #state: State

  constructor(state: State) {
    this.#state = state
    this.#db = drizzle(state.storage)
    void state.blockConcurrencyWhile(() => migrate(this.#db, MIGRATIONS))
  }

  async fetch(request: Request): Promise<Response> {
    const { target, method, args } = decode(await request.text()) as Call
    const changed: string[] = []
    const wake = async (stream: string) => void changed.push(stream)
    // The type differs only by the schema, which Wica's adapters do not use.
    const db = this.#db as unknown as SqliteSyncDatabase
    let answer: Answer
    try {
      if (target === 'gone') {
        // The object's database is gone, tables and all, as a closed database is.
        await this.#state.storage.deleteAll()
        answer = { value: null, changed }
      } else if (target === 'known') {
        await knowing(db, args[0] as Known)
        answer = { value: null, changed }
      } else if (target === 'rolled-back') {
        // The writes of a log over a transaction, which then rolls back.
        try {
          db.transaction((tx) => {
            const log = sqliteSyncLog(tx as SqliteSyncDatabase) as unknown as Record<
              string,
              (...a: unknown[]) => unknown
            >
            for (const [name, given] of args as [string, unknown[]][]) void log[name]?.(...given)
            throw new Rollback()
          })
        } catch (error) {
          if (!(error instanceof Rollback)) throw error
        }
        answer = { value: null, changed }
      } else {
        const port = (target === 'store'
          ? sqliteAgentStore(db, sqliteSyncLog, wake, true)
          : target === 'journal'
            ? sqliteJournal(db, sqliteSyncLog, wake)
            : target === 'seen'
              ? sqliteSeenStore(db, sqliteSyncLog, wake)
              : target === 'said'
                ? saidStore(db)
                : target === 'shelf'
                  ? sqliteShelfStore(db, sqliteSyncLog, wake)
                  : (sqliteSyncLog(db) satisfies SyncLog)) as unknown as Record<
          string,
          (...a: unknown[]) => Promise<unknown>
        >
        const run = port[method]
        if (run === undefined) throw new Error(`no method ${method}`)
        answer = { value: await run.apply(port, [...args]), changed }
      }
    } catch (error) {
      const fields = typeof error === 'object' && error !== null ? { ...error } : {}
      const tag = (error as { _tag?: unknown } | null)?._tag
      answer = {
        threw: {
          ...fields,
          ...(typeof tag === 'string' ? { _tag: tag } : {}),
          message: error instanceof Error ? error.message : String(error),
        },
        changed,
      }
    }
    return new Response(encode(answer))
  }
}

export default { fetch: () => new Response(null, { status: 404 }) }
