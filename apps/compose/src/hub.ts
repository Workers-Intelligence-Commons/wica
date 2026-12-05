// The hub on Compose: Postgres for every port, `LISTEN/NOTIFY` to wake streams across processes,
// Node's WebSocket for the streams, and the hub's own accounts when they are configured.

import { upgradeWebSocket } from '@hono/node-server'
import {
  agentsRuntime,
  createHub,
  createQuotas,
  type PostgresDatabase,
  type SignInMethod,
} from '@workers-intelligence-commons/wica-hub'
import { defaultModel } from '@workers-intelligence-commons/wica-hub/platform/models'
import {
  postgresAccountsDatabase,
  postgresAgentsStorage,
  type PostgresNotifications,
  postgresPorts,
  postgresWake,
} from '@workers-intelligence-commons/wica-hub/platform/postgres'
import { accountsSignIn } from '@workers-intelligence-commons/wica-hub/platform/sign-in'
import { Hono } from 'hono'
import type { Sql } from 'postgres'
import type { ComposeConfig } from './config.ts'

/** `LISTEN/NOTIFY` over postgres.js, which listens on a connection of its own. */
export function postgresJsNotifications(sql: Sql): PostgresNotifications {
  return {
    async listen(channel, onPayload) {
      const { unlisten } = await sql.listen(channel, onPayload)
      return unlisten
    },
    async notify(channel, payload) {
      await sql.notify(channel, payload)
    },
  }
}

const now = () => new Date()

export type ComposedHub = {
  readonly app: Hono
  /** Fires the agents' timers and runs their waiting queues; the process calls it on a schedule. */
  readonly agents: { tick(): Promise<{ ok: true; value: Date | null } | { ok: false }> }
  readonly close: () => Promise<void>
}

/** The hub over a Postgres database and its notifications, already migrated. */
export async function composeHub(
  config: Omit<ComposeConfig, 'databaseUrl' | 'port' | 'migrations'>,
  db: PostgresDatabase,
  notifications: PostgresNotifications,
): Promise<ComposedHub> {
  const ports = postgresPorts(db)
  const woken = await postgresWake(notifications)
  if (!woken.ok)
    throw new Error('could not listen to Postgres notifications', { cause: woken.failure })
  const { wake, close } = woken.value
  const model = defaultModel(config.model)
  const quotas = createQuotas(ports.quotas, {
    period: { kind: 'month' },
    dailyWakes: config.dailyWakes,
  })
  const runtime = agentsRuntime({
    storage: postgresAgentsStorage(db, wake),
    wake,
    model: () => model,
    toolSources: () => [],
    channels: [],
    quotas,
    now,
    newId: () => crypto.randomUUID(),
    newToken: () => crypto.randomUUID().replaceAll('-', ''),
    holder: crypto.randomUUID(),
  })
  const methods: SignInMethod[] = config.accountsSecret
    ? [
        accountsSignIn({
          database: postgresAccountsDatabase(db),
          hubUrl: config.publicUrl,
          secret: config.accountsSecret,
        }),
      ]
    : []
  const hub = createHub({
    ports,
    auth: { mode: { kind: 'hub', methods } },
    now,
    agents: {
      agents: runtime.agents,
      newId: () => crypto.randomUUID(),
      log: runtime.log,
      sockets: { server: runtime.server, upgradeWebSocket },
    },
  })
  return { app: atPublicOrigin(hub, config.publicUrl), agents: runtime.agents, close }
}

/**
 * The hub as people reach it through the reverse proxy: each request takes the public origin, so
 * the addresses the hub writes, such as its OAuth issuer, are the ones people use.
 */
function atPublicOrigin(hub: Hono, publicUrl: string): Hono {
  const origin = new URL(publicUrl).origin
  return new Hono().all('*', (c) => {
    const url = new URL(c.req.url)
    return hub.fetch(new Request(`${origin}${url.pathname}${url.search}`, c.req.raw), c.env)
  })
}
