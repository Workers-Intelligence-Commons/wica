// Giving a tool to a Wicamarade: where a dropped tool goes, when a press becomes a drag, how its
// list of tools changes, and what the toast says (ADR 0033).

import { describe, expect, test } from 'bun:test'
import {
  DRAG_FROM,
  drags,
  GIFT_NAME,
  GIFT_TO,
  giftTargetOf,
  giftWords,
  usesNow,
} from '../src/rooms/gift.ts'

/** An element of the page, inside the closest place that takes a tool, if any. */
const inside = (place: Record<string, string> | null) => ({
  closest: (selector: string) =>
    selector === `[${GIFT_TO}]` && place !== null
      ? { getAttribute: (name: string) => place[name] ?? null }
      : null,
})

describe('a dropped tool', () => {
  test('goes to the Wicamarade of the closest door, row or wall', () => {
    expect(giftTargetOf(inside({ [GIFT_TO]: 'a1', [GIFT_NAME]: 'Papers' }))).toEqual({
      id: 'a1',
      name: 'Papers',
    })
  })

  test('goes nowhere when dropped outside a place that takes one', () => {
    expect(giftTargetOf(inside(null))).toBeNull()
    expect(giftTargetOf(null)).toBeNull()
    expect(giftTargetOf(inside({ [GIFT_TO]: '' }))).toBeNull()
  })

  test('drags once the pointer moved a few pixels, so that a press stays a press', () => {
    expect(drags({ x: 0, y: 0 }, { x: DRAG_FROM - 1, y: 0 })).toBe(false)
    expect(drags({ x: 0, y: 0 }, { x: 5, y: 5 })).toBe(true)
  })
})

test('a Wicamarade uses what its lists give, until what was given or taken for a while ends', () => {
  const at = new Date('2026-12-19T10:00:00Z')
  const [soon, later, past] = [
    '2026-12-19T11:00:00Z',
    '2026-12-19T12:00:00Z',
    '2026-12-19T09:00:00Z',
  ]
  const agent = {
    connectors: ['mail'],
    machines: null,
    skills: [],
    models: [],
    temporary: [
      { kind: 'connector', id: 'mail', given: false, until: soon },
      { kind: 'connector', id: 'mail', given: true, until: later },
      { kind: 'connector', id: 'notion', given: true, until: later },
      { kind: 'skill', id: 'tidy', given: true, until: past },
    ],
  } as const
  expect(usesNow(agent, 'connector', 'mail', at)).toEqual({ uses: false, until: soon })
  expect(usesNow(agent, 'connector', 'notion', at)).toEqual({ uses: true, until: later })
  expect(usesNow(agent, 'skill', 'tidy', at)).toEqual({ uses: false, until: null })
  // No list of a kind means every one of it (ADR 0040).
  expect(usesNow(agent, 'machine', 'desk', at)).toEqual({ uses: true, until: null })
})

describe('the toast', () => {
  test('says the tool arrives at the next message, which costs more once, not how Wica works', () => {
    const given = giftWords('given', 'Papers', 'notion')
    expect(given).toContain('Papers gets notion from your next message')
    expect(given).toContain('costs a little more once')
    expect(given).not.toContain('conversation')
    expect(giftWords('taken', 'Papers', 'notion')).toContain('Papers stops using notion')
  })

  test('says so when nothing changes', () => {
    expect(giftWords('had', 'Papers', 'notion')).toBe('Papers already uses notion.')
    expect(giftWords('lacked', 'Papers', 'notion')).toBe('Papers does not use notion.')
  })

  test('is one sentence', () => {
    for (const change of ['given', 'taken', 'had', 'lacked'] as const)
      expect(giftWords(change, 'Papers', 'notion').match(/\.\s|\.$/gu)).toHaveLength(1)
  })
})
