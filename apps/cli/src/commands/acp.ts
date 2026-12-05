// `wica acp`: the ACP agent an editor starts (ADR 0017). It speaks ACP on standard input and
// output and reaches the hub through the hub's client: the local hub that runs, or a remote hub
// the command line signed in to.

import { basename } from 'node:path'
import { serveStdio } from '@workers-intelligence-commons/acp/node'
import { createHubClient } from '@workers-intelligence-commons/wica-hub-client'
import { type HubAccess, tokensFor, withHeaders, withTokens } from '../credentials.ts'
import { hubSessions } from '../hub-sessions.ts'
import { launchSession, runningLocalHub } from '../local-record.ts'
import type { CliPaths } from '../paths.ts'
import { sessionFile } from '../session-file.ts'

/** The hub to reach and how, or why there is none. */
async function reach(
  paths: CliPaths,
  hub: string | null,
): Promise<{ url: string; access: HubAccess } | string> {
  if (hub !== null) {
    const tokens = await tokensFor(paths.credentials, hub)
    if (tokens === null)
      return `The command line is not signed in to ${hub}: run wica login ${hub}.`
    return { url: hub, access: withTokens(paths.credentials, hub, tokens) }
  }
  const running = await runningLocalHub(paths.localHub)
  if (!running.ok) return `Could not read ${paths.localHub}.`
  if (running.value === null)
    return 'No local hub runs: start it with wica, or name a hub with --hub.'
  const session = await launchSession(running.value)
  if (!session.ok) return `The local hub refused the command line: ${session.failure._tag}.`
  return { url: running.value.url, access: withHeaders({ cookie: session.value }) }
}

export async function acp(options: {
  readonly paths: CliPaths
  readonly hub: string | null
  readonly log: (line: string) => void
}): Promise<number> {
  const reached = await reach(options.paths, options.hub)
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
  return 0
}
