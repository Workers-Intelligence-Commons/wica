// The agents of a hub with their streams: the agents module over a storage, the sync server that
// serves their streams, and the writer that wakes the streams' readers. Every composition root
// that runs agents builds them here, after choosing its storage and its wake adapters.

import type { PromiseJournal } from '@workers-intelligence-commons/harness'
import { conversationStream } from '@workers-intelligence-commons/wica-hub-client/protocol'
import { createAgents, type AgentsDeps } from './agents/agents.ts'
import type { AgentStore } from './agents/port.ts'
import { agentStreamRights } from './api/rights.ts'
import type { StreamServer } from './api/port.ts'
import { createSyncServer, type SyncServerOptions } from './sync/server.ts'
import type { SyncLog, SyncLogOn, Timers, Wake } from './sync/port.ts'
import { syncWriter } from './sync/writer.ts'

/** The storage of agents on one database, as a platform's adapters give it. */
export type AgentsStorage = {
  readonly store: AgentStore
  readonly journal: PromiseJournal
  readonly log: SyncLog
}

/**
 * The log of `logOn`, which wakes a stream's readers after each append that changed it. The
 * agents' storage appends to the index stream inside its own transactions and wakes no one: this
 * gives it the wake. On a driver that commits after the append returns, as Postgres does, a reader
 * woken before the commit finds nothing new and catches up at its next ping.
 */
export function wakingLog<D>(logOn: SyncLogOn<D>, wake: Wake): SyncLogOn<D> {
  return (db) => {
    const log = logOn(db)
    return {
      ...log,
      async append(stream, changes) {
        const appended = await log.append(stream, changes)
        if (appended.ok && changes.length > 0) await wake.notify(stream, { kind: 'changed' })
        return appended
      },
    }
  }
}

/** The platform's clock and timers, for a hub that runs on real time. */
export const realTimers: Timers = {
  now: () => performance.now(),
  setTimeout(run, ms) {
    const handle = setTimeout(run, ms)
    return () => clearTimeout(handle)
  },
}

export type AgentsRuntimeOptions = Omit<AgentsDeps, 'store' | 'journal' | 'live' | 'streamOf'> & {
  /** The storage, whose journal wakes the readers of a stream it changed with `changed`. */
  readonly storage: (changed: (stream: string) => Promise<void>) => AgentsStorage
  readonly wake: Wake
  readonly timers?: Timers
  readonly sync?: Partial<SyncServerOptions>
}

/**
 * Calls `tick` of the agents when their next timer is due, and at least every `maxWaitMs`, on a
 * platform whose process keeps running, such as Compose and the local hub. Returns the function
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

/** The agents, and the server of their streams, which a platform serves over its WebSocket. */
export function agentsRuntime(options: AgentsRuntimeOptions) {
  const { storage, wake, timers, sync, ...deps } = options
  const { store, journal, log } = storage(
    async (stream) => void (await wake.notify(stream, { kind: 'changed' })),
  )
  const agents = createAgents({
    ...deps,
    store,
    journal,
    live: syncWriter(log, wake),
    streamOf: conversationStream,
  })
  const server: StreamServer = createSyncServer({
    log,
    wake,
    rights: agentStreamRights(agents),
    timers: timers ?? realTimers,
    ...(sync ? { options: sync } : {}),
  })
  return { agents, log, server }
}
