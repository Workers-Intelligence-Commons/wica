// `wica acp`: the ACP agent an editor starts (ADR 0017). It speaks ACP on standard input and
// output and reaches Wica through Wica's client: the local server that runs, a remote server the
// command line signed in to, or, when neither, a local server it runs itself for as long as the
// editor keeps it (ADR 0002). The editor's files and terminal join this computer's machine paired
// with that server, wherever it runs.

import { basename } from 'node:path'
import { stdioStream } from '@workers-intelligence-commons/acp/node'
import { serveEditor, sessionFile } from '@workers-intelligence-commons/wica-acp'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import {
  type AttachServer,
  attachInProcess,
  attachOverSocket,
  attachSocketPath,
  readState,
} from '@workers-intelligence-commons/wica-machine'
import {
  type WicaAccess,
  tokensFor,
  withHeaders,
  withTokens,
} from '@workers-intelligence-commons/wica-oauth-client'
import { launchSession, runningLocalServer } from '../local-record.ts'
import type { CliPaths } from '../paths.ts'
import { type LocalServerRunOptions, runLocalServer } from './start.ts'

type Reached = {
  url: string
  access: WicaAccess
  /** Where the editor's tools join this computer's machine paired with Wica. */
  machine: AttachServer | null
  stop?: () => Promise<void>
}

/** Wica to reach and how, or why there is none. */
async function reach(options: AcpOptions): Promise<Reached | string> {
  const { paths, wica } = options
  if (wica !== null) {
    const tokens = await tokensFor(paths.credentials, wica)
    if (tokens === null)
      return `The command line is not signed in to ${wica}: run wica login ${wica}.`
    // The machine of `wica machine`, when it is paired with this server and runs.
    const state = await readState(paths.machine.state)
    const paired =
      state.ok && state.value !== null && new URL(state.value.wica).origin === new URL(wica).origin
    return {
      url: wica,
      access: withTokens(paths.credentials, wica, tokens),
      machine: paired ? attachOverSocket(attachSocketPath(paths.machine.state)) : null,
    }
  }
  const running = await runningLocalServer(paths.localServer)
  if (!running.ok) return `Could not read ${paths.localServer}.`
  if (running.value === null) {
    // No local server runs: this command runs one, without a browser, until the editor leaves.
    const started = await runLocalServer({ ...options.local, paths, port: 0, log: options.log })
    const session = await launchSession(started.record)
    if (!session.ok) {
      await started.stop()
      return `The local server refused the command line: ${session.failure._tag}.`
    }
    return {
      url: started.record.url,
      access: withHeaders({ cookie: session.value }),
      machine: started.machine ? attachInProcess(started.machine) : null,
      stop: started.stop,
    }
  }
  const session = await launchSession(running.value)
  if (!session.ok) return `The local server refused the command line: ${session.failure._tag}.`
  return {
    url: running.value.url,
    access: withHeaders({ cookie: session.value }),
    // The machine the local server's process connected to it.
    machine: attachOverSocket(attachSocketPath(paths.localMachineState)),
  }
}

export type AcpOptions = {
  readonly paths: CliPaths
  readonly wica: string | null
  readonly log: (line: string) => void
  /** What a local server this command runs needs, when no server runs and none is named. */
  readonly local: Omit<LocalServerRunOptions, 'paths' | 'port' | 'log'>
}

export async function acp(options: AcpOptions): Promise<number> {
  const reached = await reach(options)
  if (typeof reached === 'string') {
    options.log(reached)
    return 1
  }
  await serveEditor({
    stream: stdioStream(),
    client: createWicaClient({ url: reached.url, ...reached.access }),
    record: sessionFile(options.paths.sessions, reached.url),
    newId: () => crypto.randomUUID(),
    title: (cwd) => basename(cwd) || cwd,
    followWithinMs: 10_000,
    now: () => new Date().toISOString(),
    agentInfo: { name: 'wica', version: '0.0.0' },
    ...(reached.machine ? { machine: reached.machine } : {}),
    onAttachFailure: (failure) =>
      options.log(`The editor's tools are not on this machine: ${failure.message}`),
  })
  await reached.stop?.()
  return 0
}
