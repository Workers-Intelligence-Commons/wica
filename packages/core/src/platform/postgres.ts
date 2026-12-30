import { postgresFileStore } from '../files/adapters/postgres/store.ts'
import { postgresSettingStore } from '../settings/adapters/postgres/store.ts'
import { postgresNoteStore } from '../notes/adapters/postgres/store.ts'
import { lostAccess } from '../auth/access.ts'
import { type AccessEnded, tellingEnds } from '../auth/ended.ts'
import { postgresAuthStores } from '../auth/adapters/postgres/store.ts'
import { postgresConsentStore } from '../consent/adapters/postgres/store.ts'
import { postgresHealthStore } from '../health/adapters/postgres/store.ts'
import { postgresSecretStore } from '../secrets/adapters/postgres/store.ts'
import { postgresMachineStore } from '../machines/adapters/postgres/store.ts'
import { accessStore } from '../authz/adapters/access.ts'
import { contactStore } from '../contacts/adapters/store.ts'
import { linkStore } from '../links/adapters/store.ts'
import { buttonStore } from '../buttons/adapters/store.ts'
import { giftStore } from '../gifts/adapters/store.ts'
import type { WicaPorts } from '../wica.ts'
import { postgresConnectorStore } from '../connectors/adapters/postgres/store.ts'
import { postgresModelAccessStore } from '../models/adapters/postgres/store.ts'
import { postgresSkillStore } from '../skills/adapters/postgres/store.ts'
import { type AuthorizationSettings, wicaAuthorization } from './authorization.ts'
import { postgresCallStore } from '../services/adapters/postgres/store.ts'
import { rightsOf } from '../authz/port.ts'
import { bringEarlierPermissions, once, readyStores } from './earlier-permissions.ts'
import { grantStore } from '../grants/adapters/store.ts'
import { permissionStore } from '../permissions/adapters/store.ts'
import { postgresOrgStore } from '../orgs/adapters/postgres/store.ts'
import { bankStore } from '../banks/adapters/store.ts'
import { spendingStore } from '../spending/adapters/store.ts'
import { postgresQuotaStore } from '../quotas/adapters/postgres/store.ts'
import type { PostgresDatabase } from '../storage.ts'
import { postgresAgentStore as agentStoreOf } from '../agents/adapters/postgres/store.ts'
import { postgresJournal as journalOf } from '../agents/adapters/postgres/journal.ts'
import { postgresSyncLog as logOf } from '../sync/adapters/postgres/log.ts'
import { saidStore } from '../said/adapters/store.ts'
import { postgresSeenStore } from '../seen/adapters/postgres/store.ts'
import { postgresShelfStore as shelfOf } from '../shelf/adapters/postgres/store.ts'
import type { AgentsStorage } from '../runtime.ts'

/**
 * The adapters of every storage port on Postgres, for Compose and any Postgres host.
 * `ended` hears whose access just ended, to close what it had opened.
 */
export function postgresPorts(
  db: PostgresDatabase,
  settings: AuthorizationSettings = {},
  ended?: AccessEnded,
): WicaPorts {
  const kept = postgresAuthStores(db)
  const auth = ended ? tellingEnds(kept, ended) : kept
  const orgs = postgresOrgStore(db, undefined, lostAccess(auth.people))
  const access = accessStore(db)
  const authorization = wicaAuthorization(orgs, auth.people, access, settings)
  const earlier = {
    common: db,
    own: db,
    rights: rightsOf(authorization, orgs),
    now: () => new Date(),
  }
  return {
    health: postgresHealthStore(db),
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
    calls: postgresCallStore(db),
    quotas: postgresQuotaStore(db),
    spending: spendingStore(db),
    banks: bankStore(db),
    consent: postgresConsentStore(db),
    secrets: postgresSecretStore(db),
    machines: postgresMachineStore(db),
    connectors: postgresConnectorStore(db),
    models: postgresModelAccessStore(db),
    skills: postgresSkillStore(db),
    notes: postgresNoteStore(db),
    files: postgresFileStore(db),
    settings: postgresSettingStore(db),
  }
}

export { postgresSyncLog } from '../sync/adapters/postgres/log.ts'
export { postgresWake, type PostgresNotifications } from '../sync/adapters/postgres-notify/wake.ts'
export { postgresLinks } from '../machines/adapters/postgres-notify/links.ts'
export { postgresAgentStore } from '../agents/adapters/postgres/store.ts'
export { postgresJournal } from '../agents/adapters/postgres/journal.ts'

/**
 * The agents' storage on one Postgres database: their records, their conversations' journals and
 * shelves, and the streams' log, waking a stream's readers when the storage changes it.
 */
export function postgresAgentsStorage(
  db: PostgresDatabase,
): (changed: (stream: string) => Promise<void>) => AgentsStorage {
  return (changed) => ({
    store: agentStoreOf(db, logOf, changed),
    journal: journalOf(db, logOf, changed),
    log: logOf(db),
    seen: postgresSeenStore(db, logOf, changed),
    said: saidStore(db),
    shelf: shelfOf(db, logOf, changed),
  })
}

export { accessEndedOn } from './access.ts'
