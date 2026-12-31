import { Database } from 'bun:sqlite'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import type { SqliteSyncDatabase } from '../../../src/storage.ts'
import type { World } from './world.ts'

/**
 * Wica's SQLite database, which the simulation stops: down for a while, or killed at a chosen
 * statement, inside a transaction or not. A statement that fails throws, so a transaction it was
 * part of rolls back, as after a crash.
 */
export class FaultyDatabase {
  readonly db: SqliteSyncDatabase
  /** The database refuses every statement until this time. */
  downUntil = 0
  /** Statements left before the next one fails; `null` when no failure is planned. */
  failIn: number | null = null
  readonly #client: Database
  readonly #world: World

  constructor(world: World) {
    this.#world = world
    this.#client = new Database(':memory:')
    const check = () => this.#check()
    const client = this.#client
    const faulty = new Proxy(client, {
      get(target, property) {
        if (property === 'prepare') {
          return (...args: Parameters<Database['prepare']>) => {
            const statement = target.prepare(...args)
            return new Proxy(statement, {
              get(inner, name) {
                const value: unknown = Reflect.get(inner, name)
                if (typeof value !== 'function') return value
                if (name === 'run' || name === 'all' || name === 'get' || name === 'values')
                  return (...params: unknown[]) => {
                    check()
                    return (value as (...p: unknown[]) => unknown).apply(inner, params)
                  }
                return (value as (...p: unknown[]) => unknown).bind(inner)
              },
            })
          }
        }
        const value: unknown = Reflect.get(target, property)
        return typeof value === 'function'
          ? (value as (...a: unknown[]) => unknown).bind(target)
          : value
      },
    })
    this.db = drizzle(faulty)
    migrate(drizzle(client), {
      migrationsFolder: fileURLToPath(new URL('../../../migrations/sqlite', import.meta.url)),
    })
    client.run('PRAGMA foreign_keys = ON')
  }

  #check() {
    if (this.#world.now < this.downUntil) throw new Error('the database is down')
    if (this.failIn === null) return
    if (this.failIn > 0) {
      this.failIn -= 1
      return
    }
    this.failIn = null
    throw new Error('the database was killed')
  }

  /** Reads the database without faults, as the judge of a scenario does. */
  get reader(): SqliteSyncDatabase {
    return drizzle(this.#client)
  }
}
