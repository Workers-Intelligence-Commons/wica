import { createHub } from '@workers-intelligence-commons/wica-hub'
import { postgresPorts } from '@workers-intelligence-commons/wica-hub/platform/postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import type { Hono } from 'hono'
import postgres from 'postgres'

/** The hub on Compose: storage on the Postgres server at `databaseUrl`. */
export function composeHub(databaseUrl: string): Hono {
  return createHub({
    ports: postgresPorts(drizzle(postgres(databaseUrl))),
    // The sign-in methods come with the hub's configuration.
    auth: { mode: { kind: 'hub', methods: [] } },
    now: () => new Date(),
  })
}
