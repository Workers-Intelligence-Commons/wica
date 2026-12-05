import { Database } from 'bun:sqlite'
import { createHub } from '@workers-intelligence-commons/wica-hub'
import { sqlitePorts } from '@workers-intelligence-commons/wica-hub/platform/sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import type { Hono } from 'hono'

/**
 * The local hub of the command line: storage in the SQLite file at `path`, one person, and the
 * browser signed in by `launchToken`, which the command line puts in the address it opens.
 */
export function localHub(path: string, launchToken: string): Hono {
  return createHub({
    ports: sqlitePorts(drizzle(new Database(path))),
    auth: { mode: { kind: 'single-person', launchToken } },
    now: () => new Date(),
  })
}
