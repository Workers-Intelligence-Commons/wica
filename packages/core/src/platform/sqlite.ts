import { sqliteFileStore } from '../files/adapters/sqlite/store.ts'
import { sqliteSettingStore } from '../settings/adapters/sqlite/store.ts'
import { sqliteNoteStore } from '../notes/adapters/sqlite/store.ts'
import { lostAccess } from '../auth/access.ts'
import { type AccessEnded, tellingEnds } from '../auth/ended.ts'
import { sqliteAuthStores } from '../auth/adapters/sqlite/store.ts'
import { sqliteConsentStore } from '../consent/adapters/sqlite/store.ts'
import { sqliteHealthStore } from '../health/adapters/sqlite/store.ts'
import { sqliteSecretStore } from '../secrets/adapters/sqlite/store.ts'
import { sqliteMachineStore } from '../machines/adapters/sqlite/store.ts'
import { accessStore } from '../authz/adapters/access.ts'
import { contactStore } from '../contacts/adapters/store.ts'
import { linkStore } from '../links/adapters/store.ts'
import { buttonStore } from '../buttons/adapters/store.ts'
import { giftStore } from '../gifts/adapters/store.ts'
import type { WicaPorts } from '../wica.ts'
import { sqliteConnectorStore } from '../connectors/adapters/sqlite/store.ts'
import { sqliteModelAccessStore } from '../models/adapters/sqlite/store.ts'
import { sqliteSkillStore } from '../skills/adapters/sqlite/store.ts'
import { type AuthorizationSettings, wicaAuthorization } from './authorization.ts'
import { sqliteCallStore } from '../services/adapters/sqlite/store.ts'
import { rightsOf } from '../authz/port.ts'
import { bringEarlierPermissions, once, readyStores } from './earlier-permissions.ts'
import { grantStore } from '../grants/adapters/store.ts'
import { permissionStore } from '../permissions/adapters/store.ts'
import { sqliteOrgStore } from '../orgs/adapters/sqlite/store.ts'
import { bankStore } from '../banks/adapters/store.ts'
import { spendingStore } from '../spending/adapters/store.ts'
import { sqliteQuotaStore } from '../quotas/adapters/sqlite/store.ts'
import type { SqliteDatabase, SqliteSyncDatabase } from '../storage.ts'
import { sqliteAgentStore as agentStoreOf } from '../agents/adapters/sqlite/store.ts'
import { sqliteJournal as journalOf } from '../agents/adapters/sqlite/journal.ts'
import { sqliteSyncLog as logOf } from '../sync/adapters/sqlite/log.ts'
import { saidStore } from '../said/adapters/store.ts'
import { sqliteSeenStore } from '../seen/adapters/sqlite/store.ts'
import { sqliteShelfStore as shelfOf } from '../shelf/adapters/sqlite/store.ts'
import type { AgentsStorage } from '../runtime.ts'

/**
 * The adapters of every storage port on SQLite, for D1, Durable Objects and the local server.
 * `ended` hears whose access just ended, to close what it had opened.
 */
export function sqlitePorts(
  db: SqliteDatabase,
  settings: AuthorizationSettings = {},
  ended?: AccessEnded,
): WicaPorts {
  const kept = sqliteAuthStores(db)
  const auth = ended ? tellingEnds(kept, ended) : kept
  const orgs = sqliteOrgStore(db, undefined, lostAccess(auth.people))
  const access = accessStore(db)
  const authorization = wicaAuthorization(orgs, auth.people, access, settings)
  const earlier = {
    common: db,
    own: db,
    rights: rightsOf(authorization, orgs),
    now: () => new Date(),
  }
  return {
    health: sqliteHealthStore(db),
    auth,
    orgs,
    authorization,
    access,
    contacts: contactStore(db),
    links: linkStore(db),
    buttons: buttonStore(db),
    gifts: giftStore(db),
    ...readyStores(
      { permissions: permissionStore(db), grants: grantStore(db) },
      once(() => bringEarlierPermissions(earlier)),
    ),
    calls: sqliteCallStore(db),
    quotas: sqliteQuotaStore(db),
    spending: spendingStore(db),
    banks: bankStore(db),
    consent: sqliteConsentStore(db),
    secrets: sqliteSecretStore(db),
    machines: sqliteMachineStore(db),
    connectors: sqliteConnectorStore(db),
    models: sqliteModelAccessStore(db),
    skills: sqliteSkillStore(db),
    notes: sqliteNoteStore(db),
    files: sqliteFileStore(db),
    settings: sqliteSettingStore(db),
  }
}

export { sqliteSyncLog } from '../sync/adapters/sqlite/log.ts'
export { sqliteAgentStore } from '../agents/adapters/sqlite/store.ts'
export { sqliteJournal } from '../agents/adapters/sqlite/journal.ts'

/**
 * The agents' storage on one Sqlite database: their records, their conversations' journals and
 * shelves, and the streams' log, waking a stream's readers when the storage changes it. `apart` when
 * the agents of other people are in other databases.
 */
export function sqliteAgentsStorage(
  db: SqliteSyncDatabase,
  apart = false,
): (changed: (stream: string) => Promise<void>) => AgentsStorage {
  return (changed) => ({
    store: agentStoreOf(db, logOf, changed, apart),
    journal: journalOf(db, logOf, changed),
    log: logOf(db),
    seen: sqliteSeenStore(db, logOf, changed),
    said: saidStore(db),
    shelf: shelfOf(db, logOf, changed),
  })
}
