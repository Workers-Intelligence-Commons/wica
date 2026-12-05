import { postgresAuthStores } from '../auth/adapters/postgres/store.ts'
import { postgresHealthStore } from '../health/adapters/postgres/store.ts'
import type { HubPorts } from '../hub.ts'
import type { PostgresDatabase } from '../storage.ts'

/** The adapters of every storage port on Postgres, for Compose and any Postgres host. */
export function postgresPorts(db: PostgresDatabase): HubPorts {
  return { health: postgresHealthStore(db), auth: postgresAuthStores(db) }
}

export { postgresAccountsDatabase } from '../auth/adapters/postgres/accounts.ts'
