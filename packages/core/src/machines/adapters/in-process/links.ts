// The machines whose sockets this process holds. It serves a server that runs as one process, and it
// is the local part of every other adapter that holds sockets: a machine's Durable Object, and
// each process of a Compose deployment.

import { fail, ok } from '../../../result.ts'
import type { LinkHost, MachineConnection, MachineLinks } from '../../port.ts'

export type InProcessLinks = MachineLinks &
  LinkHost & {
    /** The connection of `machineId` this process holds, if any. */
    connection(machineId: string): MachineConnection | undefined
    /**
     * The connection of `machineId` once it is attached here, or `null` when `deadline` passes or
     * `signal` aborts first.
     */
    waitFor(
      machineId: string,
      deadline: Date,
      signal?: AbortSignal,
    ): Promise<MachineConnection | null>
    /** The machines whose connection this process holds. */
    machineIds(): string[]
    /**
     * Calls `listener` with each connection attached or detached here, until the returned
     * function is called.
     */
    watch(listener: (change: 'attached' | 'detached', machineId: string) => void): () => void
  }

/** The connection of `machineId` once it is attached, or `null` when `deadline` or `signal` comes first. */
function waitFor(
  links: InProcessLinks,
  waiting: Map<string, Set<(c: MachineConnection) => void>>,
  machineId: string,
  deadline: Date,
  signal?: AbortSignal,
): Promise<MachineConnection | null> {
  const current = links.connection(machineId)
  if (current) return Promise.resolve(current)
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise((resolve) => {
    const waiters = waiting.get(machineId) ?? new Set()
    waiting.set(machineId, waiters)
    const finish = (connection: MachineConnection | null) => {
      clearTimeout(timer)
      waiters.delete(wake)
      if (waiters.size === 0 && waiting.get(machineId) === waiters) waiting.delete(machineId)
      signal?.removeEventListener('abort', abort)
      resolve(connection)
    }
    const wake = (connection: MachineConnection) => finish(connection)
    const abort = () => finish(null)
    const timer = setTimeout(() => finish(null), Math.max(0, deadline.getTime() - Date.now()))
    waiters.add(wake)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

export function inProcessLinks(): InProcessLinks {
  const connections = new Map<string, MachineConnection>()
  const waiting = new Map<string, Set<(c: MachineConnection) => void>>()
  const watchers = new Set<(change: 'attached' | 'detached', machineId: string) => void>()
  const tell = (change: 'attached' | 'detached', machineId: string) => {
    for (const watcher of watchers) watcher(change, machineId)
  }

  const links: InProcessLinks = {
    attach(connection) {
      const previous = connections.get(connection.machineId)
      connections.set(connection.machineId, connection)
      if (previous && previous !== connection) previous.close()
      const waiters = waiting.get(connection.machineId)
      waiting.delete(connection.machineId)
      for (const wake of waiters ?? []) wake(connection)
      tell('attached', connection.machineId)
    },
    detach(connection) {
      if (connections.get(connection.machineId) !== connection) return
      connections.delete(connection.machineId)
      tell('detached', connection.machineId)
    },
    connection: (machineId) => connections.get(machineId),
    waitFor: (machineId, deadline, signal) => waitFor(links, waiting, machineId, deadline, signal),
    machineIds: () => [...connections.keys()],
    watch(listener) {
      const own = (change: 'attached' | 'detached', machineId: string) =>
        listener(change, machineId)
      watchers.add(own)
      return () => watchers.delete(own)
    },

    online: async (machineId) => ok(connections.has(machineId)),
    async call(machineId, call) {
      const connection =
        call.wait === null
          ? connections.get(machineId)
          : await links.waitFor(machineId, call.wait, call.signal)
      if (!connection) {
        return fail(call.wait === null ? { _tag: 'MachineOffline' } : { _tag: 'DeadlineExceeded' })
      }
      try {
        return ok(await connection.call(call.tool, call.input, call.signal))
      } catch (cause) {
        return fail({ _tag: 'ConnectionLost', cause })
      }
    },
    async forward(machineId, request, signal) {
      const connection = connections.get(machineId)
      if (!connection) return fail({ _tag: 'MachineOffline' })
      return connection.forward(request, signal)
    },
    async pushLocalServers(machineId, servers) {
      connections.get(machineId)?.pushLocalServers(servers)
      return ok(undefined)
    },
    async disconnect(machineId) {
      connections.get(machineId)?.close()
      return ok(undefined)
    },
  }
  return links
}
