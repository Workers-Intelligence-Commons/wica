import { ok } from '../../../result.ts'
import type { Wake, WakeEvent } from '../../port.ts'

/**
 * Wakes the listeners of one process, for the local server and inside a Durable Object. Listeners
 * run in a later microtask, never inside `notify`.
 */
export function inProcessWake(): Wake {
  const listeners = new Map<string, Set<(event: WakeEvent) => void>>()
  return {
    async notify(stream, event) {
      const current = [...(listeners.get(stream) ?? [])]
      if (current.length > 0) queueMicrotask(() => current.forEach((listener) => listener(event)))
      return ok(undefined)
    },
    listen(stream, listener) {
      const set = listeners.get(stream) ?? new Set()
      listeners.set(stream, set)
      // Each call registers once, even when the same function listens twice.
      const own = (event: WakeEvent) => listener(event)
      set.add(own)
      return () => {
        set.delete(own)
        if (set.size === 0) listeners.delete(stream)
      }
    },
  }
}
