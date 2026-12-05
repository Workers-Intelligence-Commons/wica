import { postgresHealthStore } from '../health/adapters/postgres/store.ts'
import type { HubPorts } from '../hub.ts'
import type { PostgresDatabase } from '../storage.ts'

/** The adapters of every storage port on Postgres, for Compose and any Postgres host. */
export function postgresPorts(db: PostgresDatabase): HubPorts {
  return { health: postgresHealthStore(db) }
}
export { postgresSyncLog } from '../sync/adapters/postgres/log.ts'
export { postgresWake, type PostgresNotifications } from '../sync/adapters/postgres-notify/wake.ts'
