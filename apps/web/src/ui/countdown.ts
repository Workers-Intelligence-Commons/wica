// The time a toast stays: it runs while nobody looks at the toast, and holds while it is hovered
// or focused, so that a slow reader or a keyboard user can finish it. The clock and the timer are
// given, so that a test can drive them.

export type Clock = {
  readonly now: () => number
  readonly after: (ms: number, run: () => void) => () => void
}

export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, run) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}

/** Calls `done` once `ms` passed while not held. */
export function countdown(ms: number, done: () => void, clock: Clock = realClock) {
  let left = ms
  let startedAt = clock.now()
  let cancel: (() => void) | null = clock.after(left, done)
  return {
    /** Stops the time, as when the toast is hovered or focused. */
    hold() {
      if (cancel === null) return
      cancel()
      cancel = null
      left = Math.max(0, left - (clock.now() - startedAt))
    },
    /** Lets the time run again from where it stopped. */
    release() {
      if (cancel !== null) return
      startedAt = clock.now()
      cancel = clock.after(left, done)
    },
    stop() {
      cancel?.()
      cancel = null
    },
  }
}
