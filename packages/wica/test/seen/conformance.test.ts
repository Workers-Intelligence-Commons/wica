import { seenStoreConformance } from '../../src/seen/conformance.ts'
import { postgresSyncLog } from '../../src/sync/adapters/postgres/log.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { openDurableAgents } from '../durable-object/storage.ts'
import { databases } from '../storage.ts'

seenStoreConformance(
  databases,
  { postgres: postgresSyncLog, sqlite: sqliteSyncLog },
  { 'Durable Object': openDurableAgents },
)
