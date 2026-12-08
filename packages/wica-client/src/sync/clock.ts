import type { Timers } from './follower.ts'

/** The platform's clock and timers, in browsers, React Native, Bun and Node alike. */
export const defaultTimers: Timers = {
  now: () => performance.now(),
  setTimeout(run, ms) {
    const handle = setTimeout(run, ms)
    return () => clearTimeout(handle)
  },
}
