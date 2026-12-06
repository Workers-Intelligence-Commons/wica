// A real local hub on a free loopback port, with an in-memory database and a scripted model, and a
// temporary home for the files of the command line and the machine. Nothing here leaves this
// computer.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelPort } from '@workers-intelligence-commons/harness'
import { type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import { createHubClient } from '@workers-intelligence-commons/wica-hub-client'
import type { EmailSender } from '@workers-intelligence-commons/wica-hub/platform/email'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { withHeaders } from '@workers-intelligence-commons/wica-oauth-client'
import { localHub, openHubDatabase, serveLoopback } from '../src/local-hub.ts'
import { launchSession } from '../src/local-record.ts'
import { cliPaths } from '../src/paths.ts'

export type TestHub = Awaited<ReturnType<typeof startLocalHub>>

export async function startLocalHub(
  options: { script?: Script; model?: ModelPort; web?: string; email?: EmailSender } = {},
) {
  const home = await mkdtemp(join(tmpdir(), 'wica-cli-'))
  const env = { XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state') }
  const paths = cliPaths(env, home)
  const work = join(home, 'work')
  await mkdir(work)
  await mkdir(join(home, 'config', 'wica'), { recursive: true })
  await writeFile(paths.machine.settings, JSON.stringify({ folders: [work] }))

  const database = openHubDatabase(':memory:')
  const model =
    options.model ?? scriptedModel(options.script ?? (() => [{ type: 'text', text: 'Hello' }]))
  const launchToken = 'launch-token-of-the-test'
  const hub = localHub({
    db: database.db,
    launchToken,
    model,
    suites: webSuites,
    suite: defaultSuite,
    ...(options.web === undefined ? {} : { web: options.web }),
    ...(options.email === undefined ? {} : { email: options.email }),
  })
  const server = serveLoopback(hub.app, 0)
  const record = { url: server.url, launchToken }
  const session = await launchSession(record)
  if (!session.ok) throw new Error(`the launch failed: ${session.failure._tag}`)
  const cookie = session.value
  return {
    home,
    env,
    paths,
    url: server.url,
    record,
    cookie,
    agents: hub.agents,
    /** A client of the hub signed in as its person. */
    client: () => createHubClient({ url: server.url, ...withHeaders({ cookie }) }),
    get: (path: string, headers: Record<string, string> = { cookie }) =>
      fetch(`${server.url}${path}`, { headers, redirect: 'manual' }),
    stop: async () => {
      await server.stop()
      database.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}
