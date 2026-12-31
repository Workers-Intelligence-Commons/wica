import {
  agentStoreConformance,
  embeddingsConformance,
  journalAdapterConformance,
  notificationChannelConformance,
} from '../../src/agents/conformance.ts'
import { postgresSyncLog } from '../../src/sync/adapters/postgres/log.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { openDurableAgents } from '../durable-object/storage.ts'
import { databases } from '../storage.ts'
import { p256, subscription } from './keys.ts'

const logs = { postgres: postgresSyncLog, sqlite: sqliteSyncLog }

// The agents' storage of a person's Durable Object on Cloudflare, in Miniflare (ADR 0031).
const durable = { 'Durable Object': openDurableAgents }
agentStoreConformance(databases, logs, durable)
journalAdapterConformance(databases, logs, durable)
embeddingsConformance()

const vapid = await p256()
const receiver = await subscription()
notificationChannelConformance({
  publicKey: vapid.publicKey,
  privateKey: vapid.privateKey,
  receiver: { p256dh: receiver.p256dh, auth: receiver.auth },
})
