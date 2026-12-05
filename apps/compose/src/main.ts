// The process of the hub on Compose: migrates Postgres, serves the hub behind the reverse proxy,
// and fires the agents' timers.

import { serve } from '@hono/node-server'
import { tickForever } from '@workers-intelligence-commons/wica-hub'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { WebSocketServer } from 'ws'
import { readConfig } from './config.ts'
import { composeHub, postgresJsNotifications } from './hub.ts'

const config = readConfig(process.env)
const sql = postgres(config.databaseUrl)
const db = drizzle(sql)
await migrate(db, { migrationsFolder: config.migrations })
const hub = await composeHub(config, db, postgresJsNotifications(sql))
const server = serve({
  fetch: hub.app.fetch,
  port: config.port,
  websocket: { server: new WebSocketServer({ noServer: true }) },
})
const stopTicking = tickForever(hub.agents)

process.once('SIGTERM', () => {
  stopTicking()
  server.close(() => void hub.close().then(() => sql.end()))
})
