// An editor's connection to a hub (ADR 0017): its sessions are conversations of the hub, reached
// through the hub's client, and its files and terminal join the machine that runs this process for
// as long as the editor stays connected.

import type * as acp from '@agentclientprotocol/sdk'
import { acpAgent, editorOffers } from '@workers-intelligence-commons/acp'
import type { HubClient } from '@workers-intelligence-commons/wica-hub-client'
import type { AttachFailure, AttachServer } from '@workers-intelligence-commons/wica-machine'
import { editorToolsServer } from './editor-tools.ts'
import { hubSessions, type SessionRecord } from './hub-sessions.ts'
import { followTurns } from './turns.ts'

export type ServeEditorOptions = {
  /** The ACP connection to the editor, such as standard input and output. */
  readonly stream: acp.Stream
  readonly client: HubClient
  readonly record: SessionRecord
  /** A new session's identifier. */
  readonly newId: () => string
  /** The title of the loose thread a new session opens, from the editor's working folder. */
  readonly title: (cwd: string) => string
  /** How long the conversation's stream may take to open before an input fails. */
  readonly followWithinMs: number
  /** The current time, as an ISO 8601 date. */
  readonly now: () => string
  readonly agentInfo: { readonly name: string; readonly version: string }
  /** Hands the editor's tools to the machine; absent, the hub's agents do not reach the editor. */
  readonly machine?: AttachServer
  /** Hears why the editor's tools did not join the machine; the sessions work without them. */
  readonly onAttachFailure?: (failure: AttachFailure) => void
}

/** Serves the editor until it closes the connection, then takes its tools off the machine. */
export async function serveEditor(options: ServeEditorOptions): Promise<void> {
  const { sessions, newSession } = hubSessions(options)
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
  }).connect(options.stream)

  await connection.closed
  const attached = await attaching
  if (attached?.ok) await attached.value.detach()
}
