// Virtual time for the simulation: one queue of events run in time order, and the only source of
// randomness, drawn from a seed. Nothing else may read the clock or draw numbers, so a seed always
// runs the same events in the same order.

export type Rng = {
  /** A number in [0, 1). */
  next(): number
  /** An integer in [low, high]. */
  int(low: number, high: number): number
  chance(probability: number): boolean
  pick<T>(items: readonly T[]): T
}

/** mulberry32: small, fast, and good enough to drive a simulation. */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (low, high) => low + Math.floor(next() * (high - low + 1)),
    chance: (probability) => next() < probability,
    pick(items) {
      const item = items[Math.floor(next() * items.length)]
      if (item === undefined) throw new Error('pick from an empty list')
      return item
    },
  }
}

const noop = () => {}

type Scheduled = { at: number; order: number; run: () => void; cancelled: boolean }

/** Lets every promise chain started by an event finish before the next event runs. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

export class World {
  now = 0
  readonly rng: Rng
  readonly trace: string[] = []
  #order = 0
  #queue: Scheduled[] = []

  constructor(seed: number) {
    this.rng = seededRng(seed)
  }

  log(line: string) {
    this.trace.push(`${this.now} ${line}`)
  }

  /** Runs `run` at `time`, or now when `time` is past. Returns a function that cancels it. */
  at(time: number, run: () => void): () => void {
    const event: Scheduled = {
      at: Math.max(time, this.now),
      order: this.#order++,
      run,
      cancelled: false,
    }
    this.#push(event)
    return () => void (event.cancelled = true)
  }

  after(ms: number, run: () => void): () => void {
    return this.at(this.now + ms, run)
  }

  /** Runs the events up to `end` in order, then sets the clock to `end`. */
  async runUntil(end: number) {
    for (;;) {
      const first = this.#queue[0]
      if (first === undefined || first.at > end) break
      this.#pop()
      if (first.cancelled) continue
      this.now = first.at
      first.run()
      await settle()
    }
    this.now = end
  }

  // A binary heap on (at, order).
  #before(a: Scheduled, b: Scheduled) {
    return a.at < b.at || (a.at === b.at && a.order < b.order)
  }

  #push(event: Scheduled) {
    const q = this.#queue
    q.push(event)
    let i = q.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (!this.#before(q[i] as Scheduled, q[parent] as Scheduled)) break
      ;[q[i], q[parent]] = [q[parent] as Scheduled, q[i] as Scheduled]
      i = parent
    }
  }

  #pop() {
    const q = this.#queue
    const last = q.pop()
    if (last === undefined || q.length === 0) return
    q[0] = last
    let i = 0
    for (;;) {
      const l = 2 * i + 1
      const r = l + 1
      let smallest = i
      if (l < q.length && this.#before(q[l] as Scheduled, q[smallest] as Scheduled)) smallest = l
      if (r < q.length && this.#before(q[r] as Scheduled, q[smallest] as Scheduled)) smallest = r
      if (smallest === i) break
      ;[q[i], q[smallest]] = [q[smallest] as Scheduled, q[i] as Scheduled]
      i = smallest
    }
  }
}

/**
 * A machine of the simulation: a server process or a client device. Its timers do not fire while it
 * sleeps, and never once it is dead.
 */
export class Machine {
  asleepUntil = 0
  dead = false
  readonly #world: World

  constructor(world: World) {
    this.#world = world
  }

  get awake() {
    return !this.dead && this.#world.now >= this.asleepUntil
  }

  timers() {
    const world = this.#world
    return {
      now: () => world.now,
      setTimeout: (run: () => void, ms: number) => {
        let cancel = noop
        let cancelled = false
        const fire = () => {
          if (cancelled || this.dead) return
          if (world.now < this.asleepUntil) {
            cancel = world.at(this.asleepUntil, fire)
            return
          }
          run()
        }
        cancel = world.after(ms, fire)
        return () => {
          cancelled = true
          cancel()
        }
      },
    }
  }
}
