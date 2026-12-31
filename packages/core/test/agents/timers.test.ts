// Whom a timer or a check goes on for once its turn is over (ADR 0082).

import { expect, test } from 'bun:test'
import { askerOfLater } from '../../src/agents/timers.ts'
import { UNKNOWN_ASKER } from '../../src/authz/port.ts'

test('what goes on later is for one known person, or for the owner', () => {
  expect(askerOfLater()).toEqual({ askedBy: null })
  expect(askerOfLater([])).toEqual({ askedBy: null })
  expect(askerOfLater(['bob'])).toEqual({ askedBy: 'bob' })
  // Nobody stands for them, so that none outlives the access of one of them.
  expect(askerOfLater(['bob', 'carol'])).toMatchObject({ error: expect.any(String) })
  expect(askerOfLater([UNKNOWN_ASKER])).toMatchObject({ error: expect.any(String) })
})
