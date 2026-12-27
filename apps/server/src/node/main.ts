// The process of Wica's Node entry, which Compose, Docker and Fly.io run: migrates Postgres,
// serves Wica behind the reverse proxy, fires the agents' timers, forgets the guests idle for 30 days,
// tidies the files and moves them when an administrator changes their place. While Wica has no
// administrator, it prints a setup token in its log (ADR 0040). Two commands do one thing instead,
// and stop: `node main.js admin grant <email or account id>` makes that account an administrator,
// and `node main.js settings remove <name>` removes a setting of the instance (ADR 0080).

import { repeatForever, tickForever } from '@workers-intelligence-commons/wica-core'
import {
  announceSetupToken,
  grantAdministrator,
  REMOVABLE_SETTINGS,
  removeSetting,
} from '@workers-intelligence-commons/wica-core/platform/administrators'
import { postgresPorts } from '@workers-intelligence-commons/wica-core/platform/postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import {
  readVariables,
  unknownVariables,
  wrongDatabase,
  wrongStart,
} from '@workers-intelligence-commons/wica-core/platform/variables'
import { createSecrets } from '@workers-intelligence-commons/wica-core/platform/secrets'
import { createInstanceSettings } from '@workers-intelligence-commons/wica-core/platform/settings'
import postgres from 'postgres'
import { IMAGE } from './config.ts'
import { openFolder } from './objects.ts'
import { serveNode } from './serve.ts'
import { nodeWica, postgresJsNotifications } from './wica.ts'

const USAGE = [
  'Usage: node main.js admin grant <email or account id>',
  `       node main.js settings remove <${REMOVABLE_SETTINGS.join('|')}>`,
].join('\n')

const now = () => new Date()

const read = await readVariables(process.env, 'node')
for (const name of unknownVariables(process.env))
  console.error(`${name} is no variable of Wica, so it changes nothing.`)
if (!read.ok) {
  console.error(wrongStart(read.failure.problems))
  process.exit(1)
}
const config = read.value
const sql = postgres(config.databaseUrl)
const db = drizzle(sql)
const unreached = await sql`select 1`.then(
  () => null,
  (cause: unknown) => wrongDatabase(cause),
)
if (unreached !== null) {
  console.error(wrongStart([unreached]))
  process.exit(1)
}
await migrate(db, { migrationsFolder: IMAGE.migrations })
const testTools = process.argv.includes('--test-tools')
const [command, action, what] = process.argv.slice(2).filter((it) => it !== '--test-tools')
if (command !== undefined) {
  const ports = postgresPorts(db)
  const done =
    command === 'admin' && action === 'grant' && what
      ? await grantAdministrator({ people: ports.auth.people, orgs: ports.orgs }, what)
      : command === 'settings' && action === 'remove' && what
        ? await removeSetting(
            createInstanceSettings({
              store: ports.settings,
              secrets: createSecrets({ store: ports.secrets, masterKey: config.masterKey, now }),
              now,
            }),
            what,
          )
        : { ok: false, line: USAGE }
  console.log(done.line)
  await sql.end()
  process.exit(done.ok ? 0 : 1)
}
await announceSetupToken(postgresPorts(db).orgs, new Date(), (line) => console.log(line))
const wica = await nodeWica(
  { ...config, variables: process.env, testTools },
  db,
  postgresJsNotifications(sql),
  await openFolder(IMAGE.files),
)
const server = serveNode(wica.app.fetch, config.port)
const stopTicking = tickForever(wica.agents)
const stopForgetting = repeatForever(wica.forgetIdleGuests, 3_600_000)
const stopTidying = repeatForever(wica.tidyFiles, 3_600_000)
const stopMoving = repeatForever(wica.moveFiles, 10_000)

process.once('SIGTERM', () => {
  stopTicking()
  stopForgetting()
  stopTidying()
  stopMoving()
  server.close(() => void wica.close().then(() => sql.end()))
})
