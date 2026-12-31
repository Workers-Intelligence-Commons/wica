import { expect, test } from 'bun:test'
import { connectionTo } from '../src/sync/connection.ts'
import type { Timers } from '../src/sync/follower.ts'

/** Lets every promise already answered run its course. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A clock the test moves by hand. */
function clock() {
  let now = 0
  let waiting: { readonly at: number; readonly run: () => void }[] = []
  const timers: Timers = {
    now: () => now,
    setTimeout(run, ms) {
      const timer = { at: now + ms, run }
      waiting.push(timer)
      return () => void (waiting = waiting.filter((t) => t !== timer))
    },
  }
  return {
    timers,
    waiting: () => waiting.length,
    settle,
    async pass(ms: number) {
      const until = now + ms
      for (;;) {
        const next = waiting.filter((t) => t.at <= until).toSorted((a, b) => a.at - b.at)[0]
        if (!next) break
        now = next.at
        waiting = waiting.filter((t) => t !== next)
        next.run()
        await settle()
      }
      now = until
    },
  }
}

/** Wica, in reach or not, and how often it was asked. */
function setUp(answer: () => Promise<boolean> = () => Promise.resolve(reach)) {
  const time = clock()
  let asked = 0
  let returns = 0
  const connection = connectionTo({
    ask: () => {
      asked += 1
      return answer()
    },
    timers: time.timers,
    onReturn: () => void (returns += 1),
  })
  return { time, connection, asked: () => asked, returns: () => returns }
}
let reach = true

test('a connection that is lost comes back by itself once Wica answers', async () => {
  reach = false
  const { time, connection, returns } = setUp()
  const seen: string[] = []
  connection.subscribe(() => seen.push(connection.status()))
  connection.failed()
  expect(connection.status()).toBe('lost')
  await time.pass(60_000)
  expect(connection.status()).toBe('lost')
  reach = true
  // However long it was away, the person never waits more than ten seconds for it to notice.
  await time.pass(10_000)
  expect(connection.status()).toBe('ok')
  expect(seen).toEqual(['lost', 'ok'])
  expect(returns()).toBe(1)
  expect(time.waiting()).toBe(0)
})

test('the device saying its network came back asks at once', async () => {
  reach = false
  const { time, connection } = setUp()
  connection.subscribe(() => {})
  connection.failed()
  await time.pass(30_000)
  reach = true
  connection.check()
  await time.settle()
  expect(connection.status()).toBe('ok')
})

test('a network that answers nothing counts as no answer', async () => {
  const { time, connection } = setUp(() => new Promise(() => {}))
  connection.subscribe(() => {})
  connection.check()
  await time.pass(10_000)
  expect(connection.status()).toBe('lost')
})

test('one request that always fails does not ask Wica without rest', async () => {
  reach = true
  const { time, connection, asked } = setUp()
  // What a page does with a read that fails: it reads again each time Wica answers.
  connection.subscribe(() => {
    if (connection.status() === 'ok') connection.failed()
  })
  connection.failed()
  await time.pass(60_000)
  expect(asked()).toBeLessThan(12)
})

test('nobody listening, nothing is asked again', async () => {
  reach = false
  const { time, connection, asked } = setUp()
  connection.failed()
  await time.pass(60_000)
  expect(asked()).toBe(0)
})
