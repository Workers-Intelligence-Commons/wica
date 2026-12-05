// `wica acp`: the ACP agent an editor starts (ADR 0017). It speaks ACP on standard input and
// output and reaches the hub through the hub's client: the local hub that runs, a remote hub the
// command line signed in to, or, when neither, a local hub it runs itself for as long as the
// editor keeps it (ADR 0002).

import { basename } from 'node:path'
import { serveStdio } from '@workers-intelligence-commons/acp/node'
import { createHubClient } from '@workers-intelligence-commons/wica-hub-client'
import { type HubAccess, tokensFor, withHeaders, withTokens } from '../credentials.ts'
import { hubSessions } from '../hub-sessions.ts'
import { launchSession, runningLocalHub } from '../local-record.ts'
import type { CliPaths } from '../paths.ts'
import { sessionFile } from '../session-file.ts'
import { type LocalHubRunOptions, runLocalHub } from './start.ts'

type Reached = { url: string; access: HubAccess; stop?: () => Promise<void> }

/** The hub to reach and how, or why there is none. */
async function reach(options: AcpOptions): Promise<Reached | string> {
  const { paths, hub } = options
  if (hub !== null) {
    const tokens = await tokensFor(paths.credentials, hub)
    if (tokens === null)
      return `The command line is not signed in to ${hub}: run wica login ${hub}.`
    return { url: hub, access: withTokens(paths.credentials, hub, tokens) }
  }
  const running = await runningLocalHub(paths.localHub)
  if (!running.ok) return `Could not read ${paths.localHub}.`
  if (running.value === null) {
    // No local hub runs: this command runs one, without a browser, until the editor leaves.
    const started = await runLocalHub({ ...options.local, paths, port: 0, log: options.log })
    const session = await launchSession(started.record)
    if (!session.ok) {
      await started.stop()
      return `The local hub refused the command line: ${session.failure._tag}.`
    }
    return {
      url: started.record.url,
      access: withHeaders({ cookie: session.value }),
      stop: started.stop,
    }
  }
  const session = await launchSession(running.value)
  if (!session.ok) return `The local hub refused the command line: ${session.failure._tag}.`
  return { url: running.value.url, access: withHeaders({ cookie: session.value }) }
}

export type AcpOptions = {
  readonly paths: CliPaths
  readonly hub: string | null
  readonly log: (line: string) => void
  /** What a local hub this command runs needs, when no hub runs and none is named. */
  readonly local: Omit<LocalHubRunOptions, 'paths' | 'port' | 'log'>
}

export async function acp(options: AcpOptions): Promise<number> {
  const reached = await reach(options)
  if (typeof reached === 'string') {
    options.log(reached)
    return 1
  }
  const client = createHubClient({ url: reached.url, ...reached.access })
  const { sessions, newSession } = hubSessions({
    client,
    record: sessionFile(options.paths.sessions, reached.url),
    newId: () => crypto.randomUUID(),
    title: (cwd) => basename(cwd) || cwd,
    followWithinMs: 10_000,
  })
  await serveStdio({
    sessions: () => sessions,
    newConversationId: newSession,
    agentInfo: { name: 'wica', version: '0.0.0' },
  })
  await reached.stop?.()
  return 0
}
