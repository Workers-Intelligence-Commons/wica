// The process of Wica's Node entry, which Compose, Docker and Fly.io run: migrates Postgres,
// serves Wica behind the reverse proxy, fires the agents' timers, forgets the guests idle for 30 days,
// and tidies the files. While Wica has no administrator, it prints a setup token in its log (ADR 0040). Run as
// `node main.js admin grant <email or account id>`, it makes that account an administrator
// instead, and stops.

import { serve } from '@hono/node-server'
import { repeatForever, tickForever } from '@workers-intelligence-commons/wica'
import {
  announceSetupToken,
  grantAdministrator,
} from '@workers-intelligence-commons/wica/platform/administrators'
import { postgresPorts } from '@workers-intelligence-commons/wica/platform/postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { WebSocketServer } from 'ws'
import { readConfig } from './config.ts'
import { nodeWica, postgresJsNotifications } from './wica.ts'

const config = readConfig(process.env)
const sql = postgres(config.databaseUrl)
const db = drizzle(sql)
await migrate(db, { migrationsFolder: config.migrations })
const [command, action, who] = process.argv.slice(2)
if (command !== undefined) {
  const { auth, orgs } = postgresPorts(db)
  const granted =
    command === 'admin' && action === 'grant' && who
      ? await grantAdministrator({ people: auth.people, orgs }, who)
      : { ok: false, line: 'Usage: node main.js admin grant <email or account id>' }
  console.log(granted.line)
  await sql.end()
  process.exit(granted.ok ? 0 : 1)
}
await announceSetupToken(postgresPorts(db).orgs, new Date(), (line) => console.log(line))
const wica = await nodeWica(config, db, postgresJsNotifications(sql))
const server = serve({
  fetch: wica.app.fetch,
  port: config.port,
  websocket: { server: new WebSocketServer({ noServer: true }) },
})
const stopTicking = tickForever(wica.agents)
const stopForgetting = repeatForever(wica.forgetIdleGuests, 3_600_000)
const stopTidying = repeatForever(wica.tidyFiles, 3_600_000)

process.once('SIGTERM', () => {
  stopTicking()
  stopForgetting()
  stopTidying()
  server.close(() => void wica.close().then(() => sql.end()))
})
