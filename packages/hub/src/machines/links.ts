// The machines connected to this hub process, each through one live link. A link lives in the
// process that holds the machine's WebSocket, so this registry is per process.

import type { LocalServerConfig, ToolResult } from './port.ts'

/** A connected machine, which the hub calls through MCP. */
export interface MachineLink {
  readonly machineId: string
  readonly owner: string
  /** Rejects when the connection drops before the machine answers. */
  call(tool: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult>
  /** Sends the Local servers the hub now holds for the machine's owner. */
  pushLocalServers(servers: readonly LocalServerConfig[]): void
  close(): void
}

export class MachineLinks {
  readonly #links = new Map<string, MachineLink>()
  readonly #waiting = new Map<string, Set<(link: MachineLink) => void>>()

  /**
   * Holds `link` as its machine's link. A link already there is closed: the machine opened a new
   * connection, so the old one is dead even if its socket has not said so yet.
   */
  attach(link: MachineLink): void {
    const previous = this.#links.get(link.machineId)
    this.#links.set(link.machineId, link)
    if (previous && previous !== link) previous.close()
    const waiters = this.#waiting.get(link.machineId)
    this.#waiting.delete(link.machineId)
    for (const wake of waiters ?? []) wake(link)
  }

  /** Forgets `link` when it is still its machine's link. */
  detach(link: MachineLink): void {
    if (this.#links.get(link.machineId) === link) this.#links.delete(link.machineId)
  }

  get(machineId: string): MachineLink | undefined {
    return this.#links.get(machineId)
  }

  isOnline(machineId: string): boolean {
    return this.#links.has(machineId)
  }

  forOwner(owner: string): MachineLink[] {
    return [...this.#links.values()].filter((l) => l.owner === owner)
  }

  /** The machine's link once it is connected, or `null` when `deadline` passes or `signal` aborts first. */
  waitFor(
    machineId: string,
    deadline: Date,
    now: Date,
    signal?: AbortSignal,
  ): Promise<MachineLink | null> {
    const current = this.#links.get(machineId)
    if (current) return Promise.resolve(current)
    return new Promise((resolve) => {
      const waiters = this.#waiting.get(machineId) ?? new Set()
      this.#waiting.set(machineId, waiters)
      const finish = (link: MachineLink | null) => {
        clearTimeout(timer)
        waiters.delete(wake)
        signal?.removeEventListener('abort', abort)
        resolve(link)
      }
      const wake = (link: MachineLink) => finish(link)
      const abort = () => finish(null)
      const timer = setTimeout(() => finish(null), Math.max(0, deadline.getTime() - now.getTime()))
      waiters.add(wake)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }
}
