import type { Meter } from '../../src/spending/port.ts'

/** A meter that writes no row, for tests of what is not about money. */
export const uncounted: Meter = (_call, port) => (request) =>
  port({ through: (send) => send }).stream(request)
