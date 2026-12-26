import { shelfStoreConformance } from '../../src/shelf/conformance.ts'
import { postgresSyncLog } from '../../src/sync/adapters/postgres/log.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { openDurableAgents } from '../durable-object/storage.ts'
import { databases } from '../storage.ts'

shelfStoreConformance(
  databases,
  { postgres: postgresSyncLog, sqlite: sqliteSyncLog },
  // A person's Durable Object on Cloudflare, in Miniflare (ADR 0031).
  { 'Durable Object': openDurableAgents },
)
