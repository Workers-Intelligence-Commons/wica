import { postgresAuthStores } from '../auth/adapters/postgres/store.ts'
import { postgresConsentStore } from '../consent/adapters/postgres/store.ts'
import { postgresHealthStore } from '../health/adapters/postgres/store.ts'
import { postgresSecretStore } from '../secrets/adapters/postgres/store.ts'
import type { HubPorts } from '../hub.ts'
import { postgresOrgStore } from '../orgs/adapters/postgres/store.ts'
import { postgresQuotaStore } from '../quotas/adapters/postgres/store.ts'
import type { PostgresDatabase } from '../storage.ts'

/** The adapters of every storage port on Postgres, for Compose and any Postgres host. */
export function postgresPorts(db: PostgresDatabase): HubPorts {
  return {
    health: postgresHealthStore(db),
    auth: postgresAuthStores(db),
    orgs: postgresOrgStore(db),
    quotas: postgresQuotaStore(db),
    consent: postgresConsentStore(db),
    secrets: postgresSecretStore(db),
  }
}

export { postgresAccountsDatabase } from '../auth/adapters/postgres/accounts.ts'
export { postgresSyncLog } from '../sync/adapters/postgres/log.ts'
export { postgresWake, type PostgresNotifications } from '../sync/adapters/postgres-notify/wake.ts'
