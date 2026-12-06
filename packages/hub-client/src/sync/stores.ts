import type { ReplicaStore } from './follower.ts'
import type { ReplicaSnapshot } from './replica.ts'

/** Keeps replicas for the life of the page: a reload of the page starts from nothing. */
export function memoryReplicaStore(): ReplicaStore {
  const kept = new Map<string, ReplicaSnapshot>()
  return {
    load: async (stream) => kept.get(stream) ?? null,
    async save(stream, snapshot) {
      if (snapshot === null) kept.delete(stream)
      else kept.set(stream, snapshot)
    },
  }
}

/**
 * Text values by key that outlive the page or the application, as IndexedDB on the web or
 * AsyncStorage in React Native keep them.
 */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
  /** Every key the storage holds. */
  keys(): Promise<readonly string[]>
}

/** A replica store that can also forget every replica, as signing out of the device does. */
export type DeviceReplicaStore = ReplicaStore & { forgetAll(): Promise<void> }

const isSnapshot = (value: unknown): value is ReplicaSnapshot =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { position?: unknown }).position === 'number' &&
  Array.isArray((value as { entries?: unknown }).entries)

/**
 * Keeps each stream's replica in `storage` under `prefix`, so the client resumes from its
 * position after a reload and shows what it holds while offline (ADR 0011). A replica it cannot
 * read is taken as absent: the hub sends the stream again.
 */
export function storageReplicaStore(
  storage: KeyValueStorage,
  prefix = 'wica:replica:',
): DeviceReplicaStore {
  return {
    async load(stream) {
      const text = await storage.getItem(prefix + stream)
      if (text === null) return null
      try {
        const value: unknown = JSON.parse(text)
        return isSnapshot(value) ? value : null
      } catch {
        return null
      }
    },
    async save(stream, snapshot) {
      if (snapshot === null) await storage.removeItem(prefix + stream)
      else await storage.setItem(prefix + stream, JSON.stringify(snapshot))
    },
    async forgetAll() {
      const keys = await storage.keys()
      for (const key of keys) if (key.startsWith(prefix)) await storage.removeItem(key)
    },
  }
}
