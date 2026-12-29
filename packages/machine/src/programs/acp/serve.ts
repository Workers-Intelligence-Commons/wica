// An editor's connection to a server (ADR 0017): its sessions are conversations of Wica, reached
// through Wica's client, and its files and terminal join the machine that runs this process for
// as long as the editor stays connected.

import type * as acp from '@agentclientprotocol/sdk'
import { acpAgent, editorOffers } from '@workers-intelligence-commons/acp'
import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import type { AttachFailure, AttachServer } from '../../index.ts'
import { editorToolsServer } from './editor-tools.ts'
import { type InWords, wicaSessions, type SessionRecord } from './wica-sessions.ts'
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
  /** Puts what the editor shows of a failure in the person's language; absent, it stays in English. */
  readonly inWords?: InWords
  /** The current time, as an ISO 8601 date. */
  readonly now: () => string
  /** What the editor reads of the agent; the editor's tools report the same version. */
  readonly agentInfo: { readonly name: string; readonly version: string }
  /** Hands the editor's tools to the machine; absent, Wica's agents do not reach the editor. */
  readonly machine?: AttachServer
  /** Hears why the editor's tools did not join the machine; the sessions work without them. */
  readonly onAttachFailure?: (failure: AttachFailure) => void
}

/** Serves the editor until it closes the connection, then takes its tools off the machine. */
export async function serveEditor(options: ServeEditorOptions): Promise<void> {
  const { sessions, newSession } = wicaSessions(options)
  const followed = followTurns(sessions)
  const cwds = new Map<string, string>()
  let attaching: ReturnType<AttachServer> | undefined

  const connection = acpAgent({
    sessions: (capabilities, info) => {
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
            // The name the editor gives for itself tells editors apart in the machine's settings;
            // it proves nothing (ADR 0053). A blank one counts as none.
            name: info?.name.trim() ? info.name : undefined,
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
