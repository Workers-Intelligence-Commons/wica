// The words, the days and the bars of the page of spending (the wica-interface skill, "Costs"): what
// is unknown or covered by a subscription is never written as an amount, and no day is lost.

import { describe, expect, test } from 'bun:test'
import type { OwnSpendingView, SpentView } from '@workers-intelligence-commons/wica-client/api'
import {
  amount,
  barsOf,
  barWords,
  costWords,
  dayIn,
  limitWords,
  meterShort,
  meterWords,
  periodDays,
  stepsOf,
  tightest,
} from '../src/spending/words.ts'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { askWords, creditAsks, moneyIn } = await import('../src/spending/banks.ts')

const spent = (given: Partial<SpentView> = {}): SpentView => ({
  spent: 0,
  tokens: 0,
  calls: 0,
  unknown: 0,
  estimates: 0,
  ...given,
})

describe('what something cost', () => {
  test('is never nothing when it was a little, unknown or covered by a subscription', () => {
    expect(amount(0)).toBe('$0.00')
    expect(amount(0.0004)).toBe('under $0.01')
    expect(costWords(spent({ calls: 3, unknown: 3 }), false)).toBe('Price unknown')
    expect(costWords(spent({ calls: 3, unknown: 1, spent: 2 }), false)).toBe(
      '$2.00, and 1 reply at an unknown price',
    )
    expect(costWords(spent({ calls: 3, tokens: 900 }), true)).toBe('Included in the subscription')
  })

  test('shows on the meter, an unknown price included', () => {
    const view: OwnSpendingView = {
      since: '2026-12-01T12:00:00.000Z',
      spent: 0,
      unknown: 2,
      from: '2026-12-01',
      to: '2026-12-29',
      keys: [],
      earlier: null,
      limits: [],
    }
    expect(meterShort(view)).toBe('$?')
    expect(meterWords(view)).toBe('December: 2 replies at an unknown price')
    expect(meterShort({ ...view, spent: 18.4 })).toBe('$18')
    expect(meterWords({ ...view, spent: 18.4, unknown: 0 })).toBe('December: $18.40 spent')
  })
})

describe('the days', () => {
  test('are those of the zone of the person', () => {
    const night = new Date('2026-12-31T23:30:00.000Z')
    expect(dayIn('Europe/Paris', night)).toBe('2027-01-01')
    expect(dayIn('America/Montreal', night)).toBe('2026-12-31')
  })

  test('of a period hold a whole month, across a year and a leap day', () => {
    expect(periodDays('month', '2026-12-29')).toEqual({ from: '2026-12-01', to: '2026-12-29' })
    expect(periodDays('last', '2027-01-03')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodDays('last', '2028-03-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(periodDays('days30', '2026-01-10').from).toBe('2025-12-12')
  })

  test('make bars that hold everything spent, at any width', () => {
    const days = Array.from({ length: 365 }, (_, i) => ({
      day: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
      ...spent({ spent: 1, tokens: 10, calls: 1 }),
    }))
    const year = { from: '2026-01-01', to: '2026-12-31' }
    for (const most of [31, 92, 400]) {
      const bars = barsOf(
        [
          { subscription: false, days },
          { subscription: true, days: days.map((day) => ({ ...day, spent: 0 })) },
        ],
        year,
        'tokens',
        most,
      )
      expect(bars.length).toBeLessThanOrEqual(most)
      expect(bars.at(-1)?.to).toBe('2026-12-31')
      expect(bars.reduce((sum, { paid }) => sum + paid, 0)).toBe(3650)
      expect(bars.reduce((sum, { included }) => sum + included, 0)).toBe(3650)
    }
  })

  test('are said whole, with what is unknown beside the amount', () => {
    const day = { from: '2026-12-29', to: '2026-12-29' }
    const said = (given: SpentView) =>
      barWords(
        barsOf(
          [{ subscription: false, days: [{ day: day.from, ...given }] }],
          day,
          'dollars',
          31,
        )[0]!,
        'dollars',
      )
    expect(said(spent())).toBe('29 December: nothing')
    expect(said(spent({ calls: 2, unknown: 1, spent: 0.5 }))).toBe(
      '29 December: $0.50, and 1 reply at an unknown price',
    )
  })

  test('are read against steps that hold the highest of them', () => {
    for (const highest of [0.0003, 0.07, 1, 3, 18.4, 999, 1_234_567]) {
      const steps = stepsOf(highest)
      expect(steps.at(-1)!).toBeGreaterThanOrEqual(highest * 0.999999)
      expect(steps.length).toBeGreaterThan(1)
      expect(steps.length).toBeLessThanOrEqual(5)
    }
    expect(stepsOf(0)).toEqual([0])
  })
})

test('the limit nearest its end shows first, and says when it starts again', () => {
  const bank = {
    kind: 'bank',
    id: 'b',
    name: 'Shared credit',
    own: true,
    spent: 0.5,
    limit: 1,
    again: null,
  } as const
  const acme = {
    kind: 'organization',
    id: 'o',
    name: 'Acme',
    own: true,
    spent: 9,
    limit: 10,
    again: '2027-01-01T12:00:00.000Z',
  } as const
  expect(tightest([bank, acme])).toBe(acme)
  expect(limitWords(acme)).toBe(
    'You spent $9.00 of the $10.00 Acme gives you each month. It starts again on 1 January.',
  )
  expect(limitWords(bank)).toBe('You spent $0.50 of the $1.00 the bank Shared credit gives you.')
})

describe('a bank', () => {
  test('takes an amount as people type it, and nothing else', () => {
    expect(moneyIn('5')).toBe(5)
    expect(moneyIn('$2,50')).toBe(2.5)
    for (const wrong of ['', '0', '-3', 'five', '1e9']) expect(moneyIn(wrong)).toBeNull()
  })

  test('says who waits and what one press gives them', () => {
    const asks = creditAsks({
      banks: [
        {
          id: 'b',
          name: 'Shared credit',
          left: 0,
          asks: [
            { person: 'sam', since: '', credit: 5, more: 0 },
            { person: 'mina', since: '', credit: 0, more: 1 },
          ],
        },
      ],
      people: [{ id: 'sam', name: 'Sam', username: 'sam' }],
    } as never)
    expect(asks.map((ask) => askWords(ask).gives)).toEqual([5, 1])
    expect(askWords(asks[0]!).why).toStartWith('The bank Shared credit is empty.')
    expect(askWords(asks[1]!).why).toStartWith('Someone spent all that Shared credit lets')
  })
})
