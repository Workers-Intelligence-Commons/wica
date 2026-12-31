// `wica acp`: the ACP agent an editor starts (ADR 0017). It speaks ACP on standard input and output
// and reaches Wica through Wica's client. The editor's files and terminal join this computer's
// machine paired with that Wica. Each program says which Wica it reaches (ADR 0090).

import { basename } from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { stdioStream } from '@workers-intelligence-commons/acp/node'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import {
  COMMAND_LINE_CLIENT,
  type Language,
  SOURCE_LANGUAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { type AttachServer, attachOverSocket, attachSocketPath, readState } from '../index.ts'
import { serveEditor, sessionFile } from './acp/index.ts'
import { tokensFor, type WicaAccess, withTokens } from './oauth-client/index.ts'
import type { ProgramPaths } from './paths.ts'
import { lineIn } from './texts/texts.ts'

/** A Wica an editor reaches, and how. */
export type Reached = {
  readonly url: string
  readonly access: WicaAccess
  /** Where the editor's tools join this computer's machine paired with Wica. */
  readonly machine: AttachServer | null
  /** Why the editor's tools may not reach a machine, for when they do not. */
  readonly noMachine?: string
}

/** The Wica at `wica`, which `wica login` signed in to, or why it cannot be reached. */
export async function reachSignedIn(
  paths: ProgramPaths,
  wica: string,
  /** What to do for the editor's tools to reach this computer's machine. */
  help: { readonly start: string; readonly pair: string },
): Promise<Reached | string> {
  const tokens = await tokensFor(paths.credentials, wica)
  if (tokens === null) return `No sign-in to ${wica} is kept here: run wica login ${wica}.`
  // Only this sign-in lets the person allow a call from their editor (ADR 0056).
  if (tokens.clientId !== COMMAND_LINE_CLIENT)
    return `The sign-in to ${wica} is from an earlier version: run wica login ${wica} again.`
  const state = await readState(paths.machine.state)
  const paired =
    state.ok && state.value !== null && new URL(state.value.wica).origin === new URL(wica).origin
  return {
    url: wica,
    access: withTokens(paths.credentials, wica, tokens),
    machine: paired ? attachOverSocket(attachSocketPath(paths.machine.state)) : null,
    noMachine: paired
      ? `this computer is not connected to ${wica} now. ${help.start}`
      : `this computer is not paired with ${wica}. ${help.pair}`,
  }
}

export type EditorOptions = {
  /** Wica to reach and how, or why there is none. */
  readonly reach: () => Promise<Reached | string>
  /** Where the conversation of each editor session is kept. */
  readonly sessions: string
  readonly version: string
  readonly log: (line: string) => void
  /** The language of the person, for what the editor shows them of a failure; English by default. */
  readonly language?: Language
}

/**
 * Answers the editor that Wica cannot be reached, and why, until it closes the connection: the
 * editor shows the reason when it opens a session, instead of a connection that closed.
 */
export async function refuseEditor(
  reason: string,
  version: string,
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
          agentInfo: { name: 'wica', version },
        },
      })
    // -32000 is the error of ACP that asks for authentication.
    else send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: reason } })
  }
}

/** Serves the editor on standard input and output until it leaves, and returns the exit code. */
export async function editor(options: EditorOptions): Promise<number> {
  const { language = SOURCE_LANGUAGE, log, version } = options
  const inWords = (line: string) => lineIn(language, line)
  const reached = await options.reach()
  if (typeof reached === 'string') {
    log(reached)
    await refuseEditor(reached, version)
    return 1
  }
  await serveEditor({
    stream: stdioStream(),
    client: createWicaClient({ url: reached.url, ...reached.access }),
    record: sessionFile(options.sessions, reached.url, inWords),
    newId: () => crypto.randomUUID(),
    title: (cwd) => basename(cwd) || cwd,
    followWithinMs: 10_000,
    inWords,
    now: () => new Date().toISOString(),
    agentInfo: { name: 'wica', version },
    ...(reached.machine ? { machine: reached.machine } : {}),
    onAttachFailure: (failure) =>
      log(
        /ENOENT|ECONNREFUSED/.test(failure.message) && reached.noMachine
          ? `Wica's agents cannot use the editor's files and terminal: ${reached.noMachine}.`
          : `Wica's agents cannot use the editor's files and terminal (${failure.message}).`,
      ),
  })
  return 0
}
