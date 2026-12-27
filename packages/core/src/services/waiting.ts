// What a reader gets of what a call that waits for the person would send (ADR 0013, ADR 0060): the
// one rule every way of reading a waiting call follows. Only the person, in Wica's own interface and
// on their asking, reads it whole; every other reader, and the person before they ask, gets it
// without what Wica hides. Pure.

import { isInterface, type Principal } from '../auth/port.ts'

export function waitingSeenBy<A>(
  principal: Principal,
  input: A,
  /** Whether the reader asked to see this one call whole, as the person does before they judge it. */
  asked: boolean,
  /** `input` without what Wica hides of it. */
  hidden: (input: A) => A,
): A {
  return asked && isInterface(principal) ? input : hidden(input)
}
