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
