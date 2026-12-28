import { fail, ok } from '../result.ts'
import type { Cap, QuotaPath, QuotaPeriod, QuotaStore, Quotas, Room, Spending } from './port.ts'

export type QuotaOptions = {
  readonly period: QuotaPeriod
  /** Wake-ups an agent may take now per UTC day when it has no limit of its own. */
  readonly dailyWakes: () => number
}

const DAY = 86_400_000

/** The quotas of Wica over `store`, with the period and default wake-up limit of Wica. */
export function createQuotas(store: QuotaStore, options: QuotaOptions): Quotas {
  return {
    async check(path, at) {
      if (!validPath(path)) return fail({ _tag: 'InvalidPath', path })
      const chain = prefixes(path)
      const caps = await store.caps(chain)
      if (!caps.ok) return caps
      const usage = await store.usage(chain, periodStart(options.period, at))
      if (!usage.ok) return usage
      const rooms = roomsOf(chain, caps.value, usage.value)
      const full = rooms.find((room) => room.limit !== null && room.used >= room.limit)
      if (full !== undefined && full.limit !== null)
        return fail({ _tag: 'QuotaExceeded', path: full.path, limit: full.limit, used: full.used })
      return ok(rooms)
    },
    async spending(paths, at) {
      const invalid = paths.find((path) => !validPath(path))
      if (invalid !== undefined) return fail({ _tag: 'InvalidPath', path: invalid })
      // Every node of every chain, read at once.
      const nodes = new Map<string, QuotaPath>()
      for (const path of paths)
        for (const prefix of prefixes(path)) nodes.set(nodeKey(prefix), prefix)
      const keys = [...nodes.keys()]
      const every = [...nodes.values()]
      const caps = await store.caps(every)
      if (!caps.ok) return caps
      const usage = await store.usage(every, periodStart(options.period, at))
      if (!usage.ok) return usage
      const capOf = new Map(keys.map((key, i) => [key, caps.value[i] ?? null]))
      const usedOf = new Map(keys.map((key, i) => [key, usage.value[i] ?? 0]))
      return ok(
        paths.map((path): Spending => {
          const chain = prefixes(path).map(nodeKey)
          const rooms = roomsOf(
            prefixes(path),
            chain.map((key) => capOf.get(key) ?? null),
            chain.map((key) => usedOf.get(key) ?? 0),
          )
          const room = rooms[rooms.length - 1] as Room
          return { ...room, cap: capOf.get(nodeKey(path)) ?? null }
        }),
      )
    },
    async record(path, amount, at) {
      if (!validPath(path)) return fail({ _tag: 'InvalidPath', path })
      return store.record(prefixes(path), periodStart(options.period, at), amount)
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

/** Start of the period that holds `at`, at midnight UTC. */
export function periodStart(period: QuotaPeriod, at: Date): Date {
  const midnight = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())
  switch (period.kind) {
    case 'day':
      return new Date(midnight)
    case 'week':
      return new Date(midnight - ((at.getUTCDay() - period.startsOn + 7) % 7) * DAY)
    case 'month':
      return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))
  }
}

/**
 * The limit and usage of each node from the instance down. A node's limit is its own cap, or its
 * share of its parent's limit, and never more than its parent's limit, since all it spends counts
 * at its parent too.
 */
function roomsOf(
  chain: readonly QuotaPath[],
  caps: readonly (Cap | null)[],
  usage: readonly number[],
): Room[] {
  const rooms: Room[] = []
  let parent: number | null = null
  chain.forEach((path, i) => {
    const cap = caps[i] ?? null
    const own =
      cap === null
        ? null
        : cap.kind === 'amount'
          ? cap.amount
          : parent === null
            ? null
            : parent * cap.share
    const limit = own === null ? parent : parent === null ? own : Math.min(own, parent)
    rooms.push({ path, limit, used: usage[i] ?? 0 })
    parent = limit
  })
  return rooms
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
