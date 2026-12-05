import { sqliteAuthStores } from '../auth/adapters/sqlite/store.ts'
import { sqliteConsentStore } from '../consent/adapters/sqlite/store.ts'
import { sqliteHealthStore } from '../health/adapters/sqlite/store.ts'
import { sqliteSecretStore } from '../secrets/adapters/sqlite/store.ts'
import { sqliteMachineStore } from '../machines/adapters/sqlite/store.ts'
import type { HubPorts } from '../hub.ts'
import { sqliteOrgStore } from '../orgs/adapters/sqlite/store.ts'
import { sqliteQuotaStore } from '../quotas/adapters/sqlite/store.ts'
import type { SqliteDatabase } from '../storage.ts'

/** The adapters of every storage port on SQLite, for D1, Durable Objects and the local hub. */
export function sqlitePorts(db: SqliteDatabase): HubPorts {
  return {
    health: sqliteHealthStore(db),
    auth: sqliteAuthStores(db),
    orgs: sqliteOrgStore(db),
    quotas: sqliteQuotaStore(db),
    consent: sqliteConsentStore(db),
    secrets: sqliteSecretStore(db),
    machines: sqliteMachineStore(db),
  }
}

export { sqliteAccountsDatabase } from '../auth/adapters/sqlite/accounts.ts'
export { sqliteSyncLog } from '../sync/adapters/sqlite/log.ts'
export { sqliteAgentStore } from '../agents/adapters/sqlite/store.ts'
export { sqliteJournal } from '../agents/adapters/sqlite/journal.ts'
