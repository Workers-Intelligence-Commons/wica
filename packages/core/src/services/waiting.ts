// What a reader gets of what a call that waits for the person would send (ADR 0013, ADR 0060): the
// one rule every way of reading a waiting call follows. Only the person, in Wica's own interface and
// on their asking, reads it whole; every other reader, and the person before they ask, gets it
// without what Wica hides. Pure.

import type { Wait } from '@workers-intelligence-commons/wica-client/api'
import { isInterface, type Principal } from '../auth/port.ts'
import { chosenBy } from './whose.ts'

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

/** What a call waits for, as an agent reads it: without its sentence. */
type WaitUnsaid = { readonly for: Wait['for'] }

/**
 * What a call waits for, as `principal` reads it. The sentence Wica says to the person quotes names
 * and descriptions others wrote, so an agent reads which service is called and with what instead
 * (ADR 0082).
 */
export function waitSeenBy(principal: Principal, wait: Wait): Wait | WaitUnsaid {
  if (principal.kind !== 'agent') return wait
  switch (wait.for) {
    case 'agreement': {
      const { joint: _said, ...rest } = wait
      return rest
    }
    case 'proposal': {
      const { says: _says, saysIn: _saysIn, fields: _fields, ...rest } = wait
      return rest
    }
    case 'secret':
      return { for: wait.for }
    default:
      return chosenBy(wait, { owner: null })
  }
}
