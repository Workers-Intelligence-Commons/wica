import { postgresAuthStores } from '../auth/adapters/postgres/store.ts'
import { postgresConsentStore } from '../consent/adapters/postgres/store.ts'
import { postgresHealthStore } from '../health/adapters/postgres/store.ts'
import { postgresSecretStore } from '../secrets/adapters/postgres/store.ts'
import { postgresMachineStore } from '../machines/adapters/postgres/store.ts'
import type { HubPorts } from '../hub.ts'
import { postgresOrgStore } from '../orgs/adapters/postgres/store.ts'
import { postgresQuotaStore } from '../quotas/adapters/postgres/store.ts'
import type { PostgresDatabase } from '../storage.ts'
import { postgresAgentStore as agentStoreOf } from '../agents/adapters/postgres/store.ts'
import { postgresJournal as journalOf } from '../agents/adapters/postgres/journal.ts'
import { postgresSyncLog as logOf } from '../sync/adapters/postgres/log.ts'
import { type AgentsStorage, wakingLog } from '../runtime.ts'
import type { Wake } from '../sync/port.ts'

/** The adapters of every storage port on Postgres, for Compose and any Postgres host. */
export function postgresPorts(db: PostgresDatabase): HubPorts {
  return {
    health: postgresHealthStore(db),
    auth: postgresAuthStores(db),
    orgs: postgresOrgStore(db),
    quotas: postgresQuotaStore(db),
    consent: postgresConsentStore(db),
    secrets: postgresSecretStore(db),
    machines: postgresMachineStore(db),
  }
}

export { postgresAccountsDatabase } from '../auth/adapters/postgres/accounts.ts'
export { postgresSyncLog } from '../sync/adapters/postgres/log.ts'
export { postgresWake, type PostgresNotifications } from '../sync/adapters/postgres-notify/wake.ts'
export { postgresAgentStore } from '../agents/adapters/postgres/store.ts'
export { postgresJournal } from '../agents/adapters/postgres/journal.ts'

/**
 * The agents' storage on one Postgres database: their records, their conversations' journals and the
 * streams' log, waking a stream's readers when the storage changes it.
 */
export function postgresAgentsStorage(
  db: PostgresDatabase,
  wake: Wake,
): (changed: (stream: string) => Promise<void>) => AgentsStorage {
  return (changed) => ({
    store: agentStoreOf(db, wakingLog(logOf, wake)),
    journal: journalOf(db, logOf, changed),
    log: logOf(db),
  })
}
