// A real local server on a free loopback port, with an in-memory database and a scripted model, and a
// temporary home for the files of the programs and the machine. Nothing here leaves this
// computer.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import type { ModelPort } from '@workers-intelligence-commons/harness'
import { type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import type { KeyStore } from '@workers-intelligence-commons/wica-machine'
import { webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { withHeaders } from '../../../packages/machine/src/programs/oauth-client/index.ts'
import {
  createSecrets,
  rawMasterKey,
} from '@workers-intelligence-commons/wica-core/platform/secrets'
import { processScripts } from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { sqlitePorts } from '@workers-intelligence-commons/wica-core/platform/sqlite'
import { migrateDatabase, type NodeSqlite } from '../src/engine/database.ts'
import { localServer, serveLoopback } from '../src/engine/local-server.ts'
import { launchSession } from '../src/engine/local-record.ts'
import { desktopPaths } from '../src/paths.ts'

export const migrations = fileURLToPath(
  new URL('../../../packages/core/migrations/sqlite', import.meta.url),
)

const scriptProcess = fileURLToPath(new URL('../src/engine/script-process.ts', import.meta.url))

export type TestWica = Awaited<ReturnType<typeof startLocalServer>>

/** A master key for tests, held in memory. */
const masterKey = rawMasterKey(async () => [new Uint8Array(32).fill(7)])

export async function startLocalServer(
  options: {
    script?: Script
    model?: ModelPort
    web?: string
    /** A value Wica keeps as a secret of its person, such as a Connector's token. */
    secret?: string
  } = {},
) {
  const home = await mkdtemp(join(tmpdir(), 'wica-cli-'))
  const env = { XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state') }
  const paths = desktopPaths(env, home)
  const work = join(home, 'work')
  await mkdir(work)
  await mkdir(join(home, 'config', 'wica'), { recursive: true })
  await writeFile(paths.machine.settings, JSON.stringify({ folders: [work] }))

  const sqlite = new DatabaseSync(':memory:')
  const db = migrateDatabase(sqlite as unknown as NodeSqlite, migrations)
  const model =
    options.model ?? scriptedModel(options.script ?? (() => [{ type: 'text', text: 'Hello' }]))
  const launchToken = 'launch-token-of-the-test'
  const wica = localServer({
    db,
    files: join(home, 'files'),
    launchToken,
    model: { id: 'scripted', port: model },
    suites: webSuites,
    ...(options.web === undefined ? {} : { web: options.web }),
    masterKey,
    scripts: processScripts({ start: () => startScriptProcess([process.execPath, scriptProcess]) }),
  })
  const server = await serveLoopback(wica.app, 0)
  const record = { url: server.url, launchToken }
  const session = await launchSession(record)
  if (!session.ok) throw new Error(`the launch failed: ${session.failure._tag}`)
  const cookie = session.value
  // The first launch makes the person the secret belongs to.
  if (options.secret !== undefined) {
    const secrets = createSecrets({
      store: sqlitePorts(db).secrets,
      masterKey,
      now: () => new Date(),
    })
    const kept = await secrets.write(
      { owner: { kind: 'person', personId: 'local' }, name: 'connector:test' },
      { kind: 'key', key: options.secret },
    )
    if (!kept.ok) throw new Error('the secret was not kept')
  }
  return {
    home,
    env,
    paths,
    url: server.url,
    record,
    cookie,
    agents: wica.agents,
    /** A client of Wica signed in as its person. */
    client: () => createWicaClient({ url: server.url, ...withHeaders({ cookie }) }),
    get: (path: string, headers: Record<string, string> = { cookie }) =>
      fetch(`${server.url}${path}`, { headers, redirect: 'manual' }),
    stop: async () => {
      await server.stop()
      sqlite.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

/** A keychain held in memory, which answers, or one that never does, as without a Secret Service. */
export function keychain(answers: boolean): KeyStore & { held: Map<string, Uint8Array> } {
  const held = new Map<string, Uint8Array>()
  const down = {
    ok: false as const,
    failure: { _tag: 'KeyStoreUnavailable' as const, cause: 'no D-Bus' },
  }
  return {
    kind: 'keychain',
    held,
    put: async (id, key) => (answers ? (held.set(id, key), { ok: true, value: undefined }) : down),
    get: async (id) => (answers ? { ok: true, value: held.get(id) ?? null } : down),
    remove: async (id) => (answers ? (held.delete(id), { ok: true, value: undefined }) : down),
  }
}
