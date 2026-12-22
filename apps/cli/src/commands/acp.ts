// `wica acp`: the ACP agent an editor starts (ADR 0017). It speaks ACP on standard input and
// output and reaches Wica through Wica's client: the local server that runs, a remote server the
// command line signed in to, or, when neither, a local server it runs itself for as long as the
// editor keeps it (ADR 0002). The editor's files and terminal join this computer's machine paired
// with that server, wherever it runs.

import { basename } from 'node:path'
import { stdioStream } from '@workers-intelligence-commons/acp/node'
import { serveEditor, sessionFile } from '@workers-intelligence-commons/wica-acp'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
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
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { VERSION } from '../config.ts'
import { launchEditor, runningLocalServer } from '../local-record.ts'
import type { CliPaths } from '../paths.ts'
import { type LocalServerRunOptions, runLocalServer } from './start.ts'

type Reached = {
  url: string
  access: WicaAccess
  /** Where the editor's tools join this computer's machine paired with Wica. */
  machine: AttachServer | null
  /** Why the editor's tools may not reach a machine, for when they do not. */
  noMachine?: string
  stop?: () => Promise<void>
}

/** Wica to reach and how, or why there is none. */
async function reach(options: AcpOptions): Promise<Reached | string> {
  const { paths, wica } = options
  if (wica !== null) {
    const tokens = await tokensFor(paths.credentials, wica)
    if (tokens === null)
      return `The command line is not signed in to ${wica}: run wica login ${wica}.`
    // Only this sign-in lets the person allow a call from their editor (ADR 0056).
    if (tokens.clientId !== COMMAND_LINE_CLIENT)
      return `The command line's sign-in to ${wica} is from an earlier version: run wica login ${wica} again.`
    // The machine of `wica machine`, when it is paired with this server and runs.
    const state = await readState(paths.machine.state)
    const paired =
      state.ok && state.value !== null && new URL(state.value.wica).origin === new URL(wica).origin
    return {
      url: wica,
      access: withTokens(paths.credentials, wica, tokens),
      machine: paired ? attachOverSocket(attachSocketPath(paths.machine.state)) : null,
      noMachine: paired
        ? 'wica machine does not run on this computer. Start it with: wica machine'
        : `this computer is not paired with ${wica}. Pair it with: wica pair ${wica}`,
    }
  }
  const running = await runningLocalServer(paths.localServer)
  if (!running.ok)
    return `Could not read ${paths.localServer}: remove it if no wica start runs, then try again.`
  if (running.value === null) {
    // No local server runs: this command runs one, without a browser, until the editor leaves.
    const started = await runLocalServer({ ...options.local, paths, port: 0, log: options.log })
    const session = await launchEditor(started.record)
    if (!session.ok) {
      await started.stop()
      return `The local server at ${started.record.url} refused the command line's session.`
    }
    return {
      url: started.record.url,
      access: withHeaders({ authorization: `Bearer ${session.value}` }),
      machine: started.machine ? attachInProcess(started.machine) : null,
      stop: started.stop,
    }
  }
  const session = await launchEditor(running.value)
  if (!session.ok)
    return session.failure._tag === 'WicaUnreachable'
      ? `The local server at ${running.value.url} does not answer: stop its wica start (pid ${running.value.pid}), then try again.`
      : `The local server at ${running.value.url} refused the command line's session.`
  return {
    url: running.value.url,
    access: withHeaders({ authorization: `Bearer ${session.value}` }),
    // The machine the local server's process connected to it.
    machine: attachOverSocket(attachSocketPath(paths.localMachineState)),
    noMachine: `this computer is not connected to the local server as a machine; see what its wica start (pid ${running.value.pid}) says`,
  }
}

export type AcpOptions = {
  readonly paths: CliPaths
  readonly wica: string | null
  readonly log: (line: string) => void
  /** What a local server this command runs needs, when no server runs and none is named. */
  readonly local: Omit<LocalServerRunOptions, 'paths' | 'port' | 'log'>
  /** Answers the editor when Wica cannot be reached; `refuseEditor` on standard input and output. */
  readonly refuse?: (reason: string) => Promise<void>
}

/**
 * Answers the editor that Wica cannot be reached, and why, until it closes the connection: the
 * editor shows the reason when it opens a session, instead of a connection that closed.
 */
export async function refuseEditor(
  reason: string,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  const lines = createInterface({ input })
  const send = (message: unknown) => output.write(`${JSON.stringify(message)}\n`)
  for await (const line of lines) {
    let request: { id?: unknown; method?: unknown }
    try {
      request = JSON.parse(line) as typeof request
    } catch {
      continue
    }
    // A notification gets no answer.
    if (request.id === undefined || request.id === null) continue
    if (request.method === 'initialize')
      send({
        jsonrpc: '2.0',
        id: request.id,
        result: {
          protocolVersion: 1,
          agentCapabilities: { loadSession: false },
          authMethods: [],
          agentInfo: { name: 'wica', version: VERSION },
        },
      })
    // -32000 is the error of ACP that asks for authentication.
    else send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: reason } })
  }
}

export async function acp(options: AcpOptions): Promise<number> {
  const reached = await reach(options)
  if (typeof reached === 'string') {
    options.log(reached)
    await (options.refuse ?? refuseEditor)(reached)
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
    agentInfo: { name: 'wica', version: VERSION },
    ...(reached.machine ? { machine: reached.machine } : {}),
    onAttachFailure: (failure) =>
      options.log(
        /ENOENT|ECONNREFUSED/.test(failure.message) && reached.noMachine
          ? `Wica's agents cannot use the editor's files and terminal: ${reached.noMachine}.`
          : `Wica's agents cannot use the editor's files and terminal (${failure.message}).`,
      ),
  })
  await reached.stop?.()
  return 0
}
