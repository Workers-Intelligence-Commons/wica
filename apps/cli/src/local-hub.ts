import { Database } from 'bun:sqlite'
import { createHub } from '@workers-intelligence-commons/wica-hub'
import { sqlitePorts } from '@workers-intelligence-commons/wica-hub/platform/sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import type { Hono } from 'hono'

/** The local hub of the command line: storage in the SQLite file at `path`. */
export function localHub(path: string): Hono {
  return createHub({ ports: sqlitePorts(drizzle(new Database(path))), now: () => new Date() })
}
