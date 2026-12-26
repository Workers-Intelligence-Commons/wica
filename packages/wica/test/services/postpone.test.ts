// Postponing a daily timer wakes its agent once for each day, whoever asks and however late the
// request comes: the interface from its form, or an agent with the same tool.

import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

type Waiting = { readonly id: string; readonly nextAt: string; readonly movedFrom: string | null }

const DAY = 86_400_000
let t: Whole
let wakes = 0
let daily: Waiting

beforeEach(async () => {
  wakes = 0
  // Its seconds are those of every time of the timer.
  setSystemTime(new Date('2026-12-05T10:00:41Z'))
  t = await whole({
    script: () => {
      wakes++
      return reply('Done.')
    },
  })
  await person('set_agent_timer', {
    agent: t.agent,
    note: 'Water the seeds',
    inMinutes: 5,
    everyMinutes: 1440,
  })
  daily = await waiting()
})
afterEach(() => t.close())

const person = (name: string, input: object) =>
  t.wica.services.byPerson(asPerson('ada'), name, input)
const waiting = async () =>
  ((await person('list_agent_timers', { agent: t.agent })) as { timers: Waiting[] }).timers[0]!
const move = (from: string, at: number) => ({
  agent: t.agent,
  timer: daily.id,
  from,
  at: new Date(at).toISOString(),
})
const HOUR = 3_600_000
const later = async (minutes: number) => {
  t.later(minutes)
  await t.wica.agents.tick()
  await t.settle()
}

test('a move asked for a time that has just fired leaves the next one where it is', async () => {
  const seen = Date.parse(daily.nextAt)
  await later(6)
  expect(wakes).toBe(1)
  // By the person's form, then by an agent that read the list before.
  const late = move(daily.nextAt, seen + 2 * HOUR)
  const answers = [
    await person('postpone_agent_timer', late),
    await t.wica.services.call(await t.caller(t.agent, 'late'), 'postpone_agent_timer', late),
  ]
  await later(180)
  expect(wakes).toBe(1)
  expect(await waiting()).toMatchObject({
    nextAt: new Date(seen + DAY).toISOString(),
    movedFrom: null,
  })
  // Both are told the time it waits for now.
  for (const answer of answers) {
    expect(JSON.stringify(answer)).toContain('TimerMoved')
    expect(JSON.stringify(answer)).toContain(new Date(seen + DAY).toISOString())
  }
})

test('moved to the minute of the time after it, the two are one, whatever the seconds', async () => {
  const next = Date.parse(daily.nextAt) + DAY
  // A form that shows minutes gives this moment, 41 seconds before the time after it.
  const minute = Math.floor(next / 60_000) * 60_000
  await person('postpone_agent_timer', move(daily.nextAt, minute))
  await later(1440 + 4)
  await later(0.5)
  await later(1)
  expect(wakes).toBe(1)
  expect(Date.parse((await waiting()).nextAt)).toBe(next + DAY)
})
