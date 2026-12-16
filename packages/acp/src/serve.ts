// An editor's connection to a server (ADR 0017): its sessions are conversations of Wica, reached
// through Wica's client, and its files and terminal join the machine that runs this process for
// as long as the editor stays connected.

import type * as acp from '@agentclientprotocol/sdk'
import { acpAgent, editorOffers } from '@workers-intelligence-commons/acp'
import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import type { AttachFailure, AttachServer } from '@workers-intelligence-commons/wica-machine'
import { editorToolsServer } from './editor-tools.ts'
import { wicaSessions, type SessionRecord } from './wica-sessions.ts'
import { followTurns } from './turns.ts'

export type ServeEditorOptions = {
  /** The ACP connection to the editor, such as standard input and output. */
  readonly stream: acp.Stream
  readonly client: WicaClient
  readonly record: SessionRecord
  /** A new session's identifier. */
  readonly newId: () => string
  /** The title of the conversation a new session opens, from the editor's working folder. */
  readonly title: (cwd: string) => string
  /** How long the conversation's stream may take to open before an input fails. */
  readonly followWithinMs: number
  /** The current time, as an ISO 8601 date. */
  readonly now: () => string
  /** What the editor reads of the agent; the editor's tools report the same version. */
  readonly agentInfo: { readonly name: string; readonly version: string }
  /** Hands the editor's tools to the machine; absent, Wica's agents do not reach the editor. */
  readonly machine?: AttachServer
  /** Hears why the editor's tools did not join the machine; the sessions work without them. */
  readonly onAttachFailure?: (failure: AttachFailure) => void
}

/**
 * `stream` as it is, and the name the editor gives for itself in the `clientInfo` of its
 * `initialize` request, once that request has come in. The name tells editors apart in the
 * machine's settings; it proves nothing (ADR 0053).
 */
function namedEditor(stream: acp.Stream): { stream: acp.Stream; name: () => string | undefined } {
  let name: string | undefined
  const seen = new TransformStream<acp.AnyMessage, acp.AnyMessage>({
    transform(message, controller) {
      if (name === undefined && 'method' in message && message.method === 'initialize') {
        const info = (message.params as { clientInfo?: { name?: unknown } } | undefined)?.clientInfo
        if (typeof info?.name === 'string' && info.name.trim() !== '') name = info.name
      }
      controller.enqueue(message)
    },
  })
  return {
    stream: { writable: stream.writable, readable: stream.readable.pipeThrough(seen) },
    name: () => name,
  }
}

/** Serves the editor until it closes the connection, then takes its tools off the machine. */
export async function serveEditor(options: ServeEditorOptions): Promise<void> {
  const editor = namedEditor(options.stream)
  const { sessions, newSession } = wicaSessions(options)
  const followed = followTurns(sessions)
  const cwds = new Map<string, string>()
  let attaching: ReturnType<AttachServer> | undefined

  const connection = acpAgent({
    sessions: (capabilities) => {
      const offers = (['read_text_file', 'write_text_file', 'run_command'] as const).some((op) =>
        editorOffers(capabilities, op),
      )
      if (options.machine && offers && attaching === undefined) {
        attaching = options.machine(
          editorToolsServer({
            editor: connection.client,
            capabilities,
            turns: followed.turns,
            cwdOf: (sessionId) => cwds.get(sessionId),
            version: options.agentInfo.version,
            name: editor.name(),
          }),
        )
        void attaching.then((done) => {
          if (!done.ok) options.onAttachFailure?.(done.failure)
        })
      }
      return followed.sessions
    },
    newConversationId: ({ cwd }) => {
      const sessionId = newSession({ cwd })
      cwds.set(sessionId, cwd)
      return sessionId
    },
    now: options.now,
    agentInfo: options.agentInfo,
  }).connect(editor.stream)

  await connection.closed
  const attached = await attaching
  if (attached?.ok) await attached.value.detach()
}
