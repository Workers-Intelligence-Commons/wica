// The agents of a server with their streams: the agents module over a storage, the sync server that
// serves their streams, and the writer that wakes the streams' readers. Every composition root
// that runs agents builds them here, after choosing its storage and its wake adapters.

import type { PromiseJournal } from '@workers-intelligence-commons/harness'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { createAgents, type AgentsDeps } from './agents/agents.ts'
import type { AgentStore } from './agents/port.ts'
import { type KnownTo, shownLog } from './agents/shown.ts'
import { filedJournal, namingOf, withFiles } from './agents/files.ts'
import type { Files } from './files/port.ts'
import type { ShelfStore } from './shelf/port.ts'
import { createShelf } from './shelf/shelf.ts'
import type { Principal } from './auth/port.ts'
import type { Authorization } from './authz/port.ts'
import { agentStreamRights } from './api/rights.ts'
import type { StreamServer } from './api/port.ts'
import type { SeenStore } from './seen/port.ts'
import { createSyncServer, type SyncServerOptions } from './sync/server.ts'
import type { SyncLog, Timers, Wake } from './sync/port.ts'
import { syncWriter } from './sync/writer.ts'

/** The storage of agents on one database, as a platform's adapters give it. */
export type AgentsStorage = {
  readonly store: AgentStore
  readonly journal: PromiseJournal
  readonly log: SyncLog
  /** What each person has seen of their conversations (ADR 0075). */
  readonly seen: SeenStore
  /** What is kept on the shelf of each conversation (ADR 0073). */
  readonly shelf: ShelfStore
}

/** The platform's clock and timers, for a server that runs on real time. */
export const realTimers: Timers = {
  now: () => performance.now(),
  setTimeout(run, ms) {
    const handle = setTimeout(run, ms)
    return () => clearTimeout(handle)
  },
}

export type AgentsRuntimeOptions = Omit<
  AgentsDeps,
  'store' | 'journal' | 'live' | 'streamOf' | 'authorization' | 'log' | 'files' | 'shelf' | 'seen'
> & {
  /** Where the files that calls return are kept (ADR 0072). */
  readonly files: Files
  /** Decides who reads which stream, and which tools each agent receives. */
  readonly authorization: Authorization
  /** The values of the secrets each person may use, which their streams never show (ADR 0060). */
  readonly knownTo: KnownTo
  /** The storage, whose journal wakes the readers of a stream it changed with `changed`. */
  readonly storage: (changed: (stream: string) => Promise<void>) => AgentsStorage
  readonly wake: Wake
  readonly timers?: Timers
  readonly sync?: Partial<SyncServerOptions>
}

/**
 * Calls `tick` of the agents when their next timer is due, and at least every `maxWaitMs`, on a
 * platform whose process keeps running, such as Compose and the local server. Returns the function
 * that stops it.
 */
export function tickForever(
  agents: { tick(): Promise<{ ok: true; value: Date | null } | { ok: false }> },
  options: { readonly now: () => Date; readonly maxWaitMs?: number } = { now: () => new Date() },
): () => void {
  const maxWaitMs = options.maxWaitMs ?? 60_000
  let stopped = false
  let handle: ReturnType<typeof setTimeout> | undefined
  const run = async () => {
    const ticked = await agents.tick().catch(() => ({ ok: false as const }))
    if (stopped) return
    const next =
      ticked.ok && ticked.value ? ticked.value.getTime() - options.now().getTime() : maxWaitMs
    handle = setTimeout(() => void run(), Math.max(0, Math.min(next, maxWaitMs)))
  }
  void run()
  return () => {
    stopped = true
    clearTimeout(handle)
  }
}

/**
 * Runs `work` now, then every `everyMs`, on a platform whose process keeps running, such as
 * Compose, for a job with no due time of its own, such as forgetting idle guests. A run that fails
 * waits for the next one. Returns the function that stops it.
 */
export function repeatForever(work: () => Promise<unknown>, everyMs: number): () => void {
  let stopped = false
  let handle: ReturnType<typeof setTimeout> | undefined
  const run = async () => {
    await work().catch(() => undefined)
    if (!stopped) handle = setTimeout(() => void run(), everyMs)
  }
  void run()
  return () => {
    stopped = true
    clearTimeout(handle)
  }
}

/** The agents, and the server of their streams, which a platform serves over its WebSocket. */
export function agentsRuntime(options: AgentsRuntimeOptions) {
  const { storage, wake, timers, sync, ...deps } = options
  const { files } = deps
  const { store, journal, log, seen, ...stored } = storage(
    async (stream) => void (await wake.notify(stream, { kind: 'changed' })),
  )
  const shelf = createShelf({ store: stored.shelf, files, now: deps.now, newId: deps.newId })
  const agents = createAgents({
    ...deps,
    model: (agent) => withFiles(deps.model(agent), agent.id, files),
    store,
    journal: filedJournal(journal, {
      files,
      store,
      unkept: (cause) =>
        console.error('a file stayed in its conversation: the store did not take it', cause),
    }),
    live: syncWriter(log, wake),
    streamOf: conversationStream,
    log,
    seen,
    shelf,
  })
  const server: StreamServer = createSyncServer<Principal>({
    log: shownLog(log, { find: (id) => agents.find(id), knownTo: deps.knownTo }),
    wake,
    rights: agentStreamRights(agents, deps.authorization),
    timers: timers ?? realTimers,
    ...(sync ? { options: sync } : {}),
  })
  return {
    agents,
    log,
    shelf,
    server,
    /** Settles the files that have waited for a day, from what the conversations hold. */
    settleFiles: () => files.settle(namingOf(store, journal, shelf)),
  }
}
