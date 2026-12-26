// The words of the paper calendar on a room's wall, and the lines of its open window.

import type { CheckRow, TimerRow } from '@workers-intelligence-commons/wica-client'
import { afterEach, describe, expect, test } from 'bun:test'
import {
  caughtUp,
  fieldValue,
  followed,
  followingOf,
  laterChoices,
  linesOf,
  lookWords as looked,
  momentWords,
  type Moved,
  movedTo,
  onPaper,
  placeWords,
  repeatWords,
  type Taken,
  watchingWords,
  watchWords,
  wasWords,
  whenWords,
} from '../src/rooms/planned.ts'

// `bun test` runs in UTC when nothing names a time zone.
const zone = process.env['TZ'] ?? 'UTC'
afterEach(() => {
  process.env['TZ'] = zone
})

/** What a check of Léo that goes on says of its last look. */
const lookWords = (last: Parameters<typeof looked>[0], when: Date) =>
  looked(last, when, false, 'Léo')

/** Saturday the 26th of December 2026, at 14:30. */
const now = new Date(2026, 11, 26, 14, 30)

test('a moment is said as a person says it', () => {
  for (const [at, words] of [
    [new Date(2026, 11, 26, 15, 5), 'today, 15:05'],
    // Tomorrow is the next day, even less than a day away.
    [new Date(2026, 11, 27, 8, 0), 'tomorrow, 8:00'],
    [new Date(2026, 11, 28, 0, 0), 'Monday, 0:00'],
    [new Date(2027, 0, 1, 9, 15), 'Friday, 9:15'],
    // A week away has the same name as today.
    [new Date(2027, 0, 2, 9, 15), '2 January, 9:15'],
    [new Date(2028, 0, 2, 9, 15), '2 January 2028, 9:15'],
    [new Date(2026, 11, 26, 14, 29), 'now'],
    // What holds a Wicamarade back shows: it did not wake when it should have.
    [new Date(2026, 11, 25, 8, 0), 'waiting since yesterday, 8:00'],
  ] as const)
    expect(whenWords(at, now)).toBe(words)
})

test('a stopped line says that putting it back wakes the Wicamarade now, once its time has passed', () => {
  expect(wasWords(new Date(2026, 11, 27, 8, 0), now)).toBe('it was tomorrow, 8:00')
  expect(wasWords(new Date(2026, 11, 26, 14, 0), now)).toContain('wakes it now')
})

test('how often it repeats is said in the largest unit that says it exactly', () => {
  expect(repeatWords(null)).toBe('once')
  const minutes = [1, 30, 60, 90, 120, 1440, 2880, 10_080]
  expect(minutes.map((count) => repeatWords(count * 60_000))).toEqual([
    'every minute',
    'every 30 minutes',
    'every hour',
    'every 90 minutes',
    'every 2 hours',
    'every day',
    'every 2 days',
    'every week',
  ])
})

const moments = (planned: Date) => laterChoices(planned, now).map((choice) => choice.at)

const said = (repeating: Parameters<typeof followingOf>[0]) =>
  laterChoices(new Date(repeating.nextAt), now, followingOf(repeating, now)).map(
    (choice) => `${choice.label}: ${whenWords(choice.at, now)}`,
  )

describe('the later moments offered', () => {
  test('count from when it was planned, or from now once that has passed', () => {
    expect(moments(new Date(2026, 11, 27, 8, 0))).toEqual([
      new Date(2026, 11, 27, 9, 0),
      new Date(2026, 11, 28, 8, 0),
      new Date(2027, 0, 3, 8, 0),
    ])
    expect(moments(new Date(2026, 11, 20, 8, 0))[0]).toEqual(new Date(2026, 11, 26, 15, 30))
  })

  test('of what repeats go no further than its next time, which is one of them', () => {
    const at = new Date(2026, 11, 27, 8, 0)
    const row = { nextAt: at.toISOString(), everyMs: 86_400_000 }
    expect(said(row)).toEqual(['One hour later: tomorrow, 9:00', 'With the next one: Monday, 8:00'])
    // Moved, it still counts from where it was; met with the next one, it goes no further.
    const moved = { ...row, movedFrom: row.nextAt }
    expect(said({ ...moved, nextAt: new Date(2026, 11, 28, 7, 30).toISOString() })).toEqual([
      'With the next one: Monday, 8:00',
    ])
    expect(said({ ...moved, nextAt: new Date(2026, 11, 28, 8, 0).toISOString() })).toEqual([])
    expect(said({ ...row, everyMs: 60_000 })).toEqual(['With the next one: tomorrow, 8:01'])
  })

  test('keep the time of day when the clocks change', () => {
    process.env['TZ'] = 'Europe/Paris'
    // The clocks of Paris go forward in the night before the 28th of March 2027.
    const [, day] = laterChoices(new Date('2027-03-27T07:00:00Z'), new Date('2027-03-20T07:00:00Z'))
    expect(day?.at.toISOString()).toBe('2027-03-28T06:00:00.000Z')
  })

  test('say when the next one really comes, an hour off its usual time once the clocks change', () => {
    process.env['TZ'] = 'Europe/Paris'
    const before = new Date('2027-03-27T06:00:00Z')
    const row = { nextAt: '2027-03-27T07:00:00.000Z', everyMs: 86_400_000 }
    const following = followingOf(row, before)!
    expect(momentWords(following, before)).toBe('tomorrow, 9:00')
    expect(
      laterChoices(new Date(row.nextAt), before, following).map((choice) =>
        momentWords(choice.at, before),
      ),
    ).toEqual(['today, 9:00', 'tomorrow, 8:00', 'tomorrow, 9:00'])
  })

  test('fill the field for a date of one’s own with the same moment', () => {
    const at = new Date(2027, 0, 3, 8, 5)
    expect(new Date(fieldValue(at))).toEqual(at)
  })
})

const row = (id: string, day: number): TimerRow => ({
  id,
  agentId: 'a1',
  conversationId: 'a1',
  note: id,
  nextAt: new Date(2027, 0, day).toISOString(),
  everyMs: null,
})
const shown = (...args: Parameters<typeof linesOf>) =>
  linesOf(...args).map(({ row: of, stopped }) => (stopped ? `(${of.id})` : of.id))

describe('the lines of the open window', () => {
  const order = ['a1/one', 'a1/two', 'a1/three']
  const stopped: Taken = { row: row('two', 2), state: 'stopped', left: false }

  test('keep their place when their moment changes, and a new one goes where it wakes', () => {
    expect(shown([], [row('one', 1), row('two', 2), row('three', 3)], new Map())).toEqual([
      'one',
      'two',
      'three',
    ])
    expect(shown(order, [row('two', 2), row('three', 3), row('one', 9)], new Map())).toEqual([
      'one',
      'two',
      'three',
    ])
    expect(shown(order, [row('one', 1), row('new', 2), row('three', 3)], new Map())).toEqual([
      'one',
      'new',
      'three',
    ])
  })

  test('keep what the person stopped where it was, whenever the list hears of it', () => {
    let taken: ReadonlyMap<string, Taken> = new Map([['a1/two', stopped]])
    const before = [row('one', 1), row('two', 2), row('three', 3)]
    const after = [row('one', 1), row('three', 3)]
    taken = caughtUp(taken, before)
    expect(shown(order, before, taken)).toEqual(['one', '(two)', 'three'])
    taken = caughtUp(taken, after)
    expect(shown(order, after, taken)).toEqual(['one', '(two)', 'three'])
    // Put back elsewhere, such as by the Wicamarade, it is planned again.
    taken = caughtUp(taken, before)
    expect(shown(order, before, taken)).toEqual(['one', 'two', 'three'])
  })

  test('keep what the person put back in sight until the list has it again', () => {
    let taken: ReadonlyMap<string, Taken> = new Map([
      ['a1/two', { ...stopped, state: 'back', left: true }],
    ])
    taken = caughtUp(taken, [row('one', 1)])
    expect(shown(order, [row('one', 1)], taken)).toEqual(['one', 'two'])
    taken = caughtUp(taken, [row('one', 1), row('two', 2)])
    expect(taken.size).toBe(0)
    // Fired since, it leaves.
    expect(shown(order, [row('one', 1)], taken)).toEqual(['one'])
  })
})

const at = (day: number) => new Date(2027, 0, day).toISOString()

describe('what was moved in the open window', () => {
  const once = movedTo(row('one', 1), at(2), undefined)
  const twice = movedTo(once.row, at(3), once)
  const held = (moved: Moved, listed: number | null) =>
    followed(new Map([['a1/one', moved]]), listed === null ? [] : [row('one', listed)]).size === 1

  test('stays as the server answered while the list shows a time it left, and no longer', () => {
    expect([once.row.nextAt, twice.row.nextAt]).toEqual([at(2), at(3)])
    expect([held(once, 1), held(twice, 1), held(twice, 2)]).toEqual([true, true, true])
    // The list caught up, someone else moved it since, or it fired.
    expect([held(once, 2), held(twice, 3), held(twice, 9), held(twice, null)]).toEqual([
      false,
      false,
      false,
      false,
    ])
  })

  test('still counts from where it was first when it repeats, and forgets it once back there', () => {
    const daily = { ...row('one', 1), everyMs: 86_400_000 }
    const moved = movedTo(daily, new Date(2027, 0, 1, 5).toISOString(), undefined)
    const again = movedTo(moved.row, new Date(2027, 0, 1, 9).toISOString(), moved)
    expect([moved.row.movedFrom, again.row.movedFrom]).toEqual([at(1), at(1)])
    expect(movedTo(again.row, at(1), again).row).toEqual(daily)
  })
})

const check = (id: string, state: CheckRow['state'] = 'watching'): CheckRow => ({
  id,
  agentId: 'a1',
  conversationId: 'a1',
  note: id,
  everyMs: 300_000,
  state,
})

describe('what is watched for', () => {
  const today = new Date(2026, 11, 26, 14, 5).toISOString()

  test('comes after what has a date, whatever is planned later', () => {
    const order = ['a1/one', 'a1/mail']
    expect(shown([], [check('mail'), row('one', 1)], new Map())).toEqual(['one', 'mail'])
    expect(shown(order, [row('one', 1), check('mail'), row('two', 2)], new Map())).toEqual([
      'one',
      'two',
      'mail',
    ])
  })

  test('says what it does now, and on the calendar what matters most of all of them', () => {
    expect(watchWords('watching', true)).toBe('not watching during the break')
    expect(watchWords('waiting', true)).toBe('waiting for your agreement')
    const [watches, waits, stopped] = [check('a'), check('b', 'waiting'), check('c', 'stopped')]
    expect(watchingWords([stopped, watches, waits], false)).toBe('waits for you')
    expect(watchingWords([stopped, watches], false)).toBe('watching')
    expect(watchingWords([stopped, watches], true)).toBe('on a break')
    expect(watchingWords([stopped], false)).toBe('watch stopped')
  })

  test('takes the paper from what has a date only while it waits for the person', () => {
    const [soon, watches, waits] = [row('one', 1), check('a'), check('b', 'waiting')]
    expect(onPaper([soon, watches])).toBe(soon)
    expect(onPaper([soon, watches, waits])).toBeUndefined()
    expect(onPaper([watches])).toBeUndefined()
  })

  test('says that it goes on in a channel that is paused', () => {
    expect(placeWords('Town', false)).toBe('Town')
    expect(placeWords('Town', true)).toBe('Town, which is paused, though this goes on')
  })

  test('says when it last looked and what it answered, in one line', () => {
    expect(lookWords(null, now)).toBe('It has not finished looking yet.')
    expect(lookWords({ at: today, answer: 'no', text: null }, now)).toBe(
      'Last looked today, 14:05: nothing new.',
    )
    expect(lookWords({ at: today, answer: 'yes', text: 'New mail:\n  Léa' }, now)).toBe(
      'Last looked today, 14:05, and found: “New mail: Léa”',
    )
    const long = lookWords({ at: today, answer: 'yes', text: 'x'.repeat(999) }, now)
    expect(long.length).toBeLessThan(250)
  })

  test('says that it failed in plain words, and who repairs it once it stopped', () => {
    const last = { at: today, answer: 'failed', text: "TypeError: 'x' of null (line 1)" } as const
    expect(looked(last, now, false, 'Léo')).toBe(
      'Last looked today, 14:05, and that failed. It will look again.',
    )
    expect(looked(last, now, true, 'Léo')).toBe(
      'Last looked today, 14:05, and that failed. It has stopped, and Léo was woken to repair it.',
    )
  })
})
