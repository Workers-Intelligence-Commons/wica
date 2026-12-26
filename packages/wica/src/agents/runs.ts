// What becomes of the run of a check that someone stops (ADR 0072).

import type { CheckRun } from './port.ts'

/**
 * `run` once it was stopped: it keeps its calls, from which it goes on later, and whoever ran it
 * finds that it is no longer theirs.
 */
export const heldRun = (run: CheckRun): CheckRun => ({
  ...run,
  state: 'held',
  answered: false,
  stops: run.stops + 1,
})
