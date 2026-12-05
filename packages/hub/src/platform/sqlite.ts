import { sqliteAuthStores } from '../auth/adapters/sqlite/store.ts'
import { sqliteHealthStore } from '../health/adapters/sqlite/store.ts'
import type { HubPorts } from '../hub.ts'
import type { SqliteDatabase } from '../storage.ts'

/** The adapters of every storage port on SQLite, for D1, Durable Objects and the local hub. */
export function sqlitePorts(db: SqliteDatabase): HubPorts {
  return { health: sqliteHealthStore(db), auth: sqliteAuthStores(db) }
}

export { sqliteAccountsDatabase } from '../auth/adapters/sqlite/accounts.ts'
