// The process of Wica on Compose: migrates Postgres, serves Wica behind the reverse proxy,
// fires the agents' timers, and forgets the guests idle for 30 days.

import { serve } from '@hono/node-server'
import { repeatForever, tickForever } from '@workers-intelligence-commons/wica'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { WebSocketServer } from 'ws'
import { readConfig } from './config.ts'
import { composeWica, postgresJsNotifications } from './wica.ts'

const config = readConfig(process.env)
const sql = postgres(config.databaseUrl)
const db = drizzle(sql)
await migrate(db, { migrationsFolder: config.migrations })
const wica = await composeWica(config, db, postgresJsNotifications(sql))
const server = serve({
  fetch: wica.app.fetch,
  port: config.port,
  websocket: { server: new WebSocketServer({ noServer: true }) },
})
const stopTicking = tickForever(wica.agents)
const stopForgetting = repeatForever(wica.forgetIdleGuests, 3_600_000)

process.once('SIGTERM', () => {
  stopTicking()
  stopForgetting()
  server.close(() => void wica.close().then(() => sql.end()))
})
