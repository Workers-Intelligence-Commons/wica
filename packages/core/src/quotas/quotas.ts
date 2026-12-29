import { fail, ok } from '../result.ts'
import type { Cap, Limit, QuotaPath, QuotaStore, Quotas } from './port.ts'

export type QuotaOptions = {
  /** Wake-ups an agent may take now per UTC day when it has no limit of its own. */
  readonly dailyWakes: () => number
}

const DAY = 86_400_000

/** The quotas of Wica over `store`, with the default wake-up limit of Wica. */
export function createQuotas(store: QuotaStore, options: QuotaOptions): Quotas {
  return {
    async limits(paths) {
      const invalid = paths.find((path) => !validPath(path))
      if (invalid !== undefined) return fail({ _tag: 'InvalidPath', path: invalid })
      // Every node of every chain, read at once.
      const nodes = new Map<string, QuotaPath>()
      for (const path of paths)
        for (const prefix of prefixes(path)) nodes.set(nodeKey(prefix), prefix)
      const caps = await store.caps([...nodes.values()])
      if (!caps.ok) return caps
      const capOf = new Map([...nodes.keys()].map((key, i) => [key, caps.value[i] ?? null]))
      return ok(
        paths.map((path): Limit => {
          const chain = prefixes(path).map((it) => ({
            cap: capOf.get(nodeKey(it)) ?? null,
            // Everyone under the instance or an organization spends the key of that level. An
            // organization and a Wicamarade each have a key of their own to pay with.
            sameKey: it.at(-1)?.kind === 'person',
          }))
          return { path, cap: chain.at(-1)?.cap ?? null, limit: limitOf(chain) }
        }),
      )
    },
    async setCap(path, cap) {
      if (!validPath(path)) return fail({ _tag: 'InvalidPath', path })
      if (cap !== null && !validCap(cap, path.length === 0))
        return fail({ _tag: 'InvalidCap', cap })
      return store.setCap(path, cap)
    },
    async ownLimits(path) {
      if (!validPath(path)) return fail({ _tag: 'InvalidPath', path })
      const caps = await store.caps([path])
      if (!caps.ok) return caps
      const wakes = await store.wakeLimit(path)
      return wakes.ok ? ok({ cap: caps.value[0] ?? null, dailyWakes: wakes.value }) : wakes
    },
    async takeWake(path, at) {
      if (!validPath(path)) return fail({ _tag: 'InvalidPath', path })
      const own = await store.wakeLimit(path)
      if (!own.ok) return own
      const limit = own.value ?? options.dailyWakes()
      const day = new Date(Math.floor(at.getTime() / DAY) * DAY)
      if (limit <= 0) return fail({ _tag: 'WakeLimitReached', path, limit })
      const taken = await store.takeWake(path, day, limit)
      if (taken.ok) return taken
      if (taken.failure._tag === 'WakeLimitReached')
        return fail({ _tag: 'WakeLimitReached', path, limit })
      return fail(taken.failure)
    },
    async setWakeLimit(path, daily) {
      if (!validPath(path)) return fail({ _tag: 'InvalidPath', path })
      if (daily !== null && !(Number.isInteger(daily) && daily >= 0))
        return fail({ _tag: 'InvalidWakeLimit', daily })
      return store.setWakeLimit(path, daily)
    },
    async forget(segment) {
      if (!validPath([segment])) return fail({ _tag: 'InvalidPath', path: [segment] })
      return store.forgetNodesWith(segment)
    },
  }
}

/**
 * The limit of the last node of a chain of caps, from the instance down. It is its own cap, or its
 * share of the limit above it. A limit holds for the key of whoever set it (ADR 0088), so what is
 * above bounds a node only when both spend the same key.
 */
function limitOf(
  chain: readonly { readonly cap: Cap | null; readonly sameKey: boolean }[],
): number | null {
  let limit: number | null = null
  for (const { cap, sameKey } of chain) {
    const above: number | null = limit
    const own: number | null =
      cap === null
        ? null
        : cap.kind === 'amount'
          ? cap.amount
          : above === null
            ? null
            : above * cap.share
    limit = !sameKey || above === null ? own : own === null ? above : Math.min(own, above)
  }
  return limit
}

const prefixes = (path: QuotaPath): QuotaPath[] =>
  Array.from({ length: path.length + 1 }, (_, i) => path.slice(0, i))

/** A node as the key of a map. */
const nodeKey = (path: QuotaPath): string => JSON.stringify(path.map(({ kind, id }) => [kind, id]))

/** The order of the kinds in a path, from the instance down. */
const DEPTH = { organization: 0, person: 1, agent: 2 } as const

const validPath = (path: QuotaPath): boolean =>
  path.every(({ kind, id }, i) => {
    const before = path[i - 1]
    return id !== '' && (before === undefined || DEPTH[before.kind] < DEPTH[kind])
  })

const validCap = (cap: Cap, root: boolean): boolean =>
  cap.kind === 'amount'
    ? Number.isFinite(cap.amount) && cap.amount >= 0
    : !root && Number.isFinite(cap.share) && cap.share >= 0 && cap.share <= 1
