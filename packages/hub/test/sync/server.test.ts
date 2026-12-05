// What the simulation cannot judge from the final state: a full socket gets no live text, and its
// changes wait until it drains.
import { expect, test } from 'bun:test'
import type { HubMessage } from '@workers-intelligence-commons/wica-hub-client/protocol'
import { ok } from '../../src/result.ts'
import { inProcessWake } from '../../src/sync/adapters/in-process/wake.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { createSyncServer, defaultSyncServerOptions } from '../../src/sync/server.ts'
import { syncWriter } from '../../src/sync/writer.ts'
import { databases } from '../storage.ts'

/** Timers the test moves forward by hand. */
function manualTimers() {
  let now = 0
  const due: { at: number; run: () => void; cancelled: boolean }[] = []
  return {
    now: () => now,
    setTimeout(run: () => void, ms: number) {
      const timer = { at: now + ms, run, cancelled: false }
      due.push(timer)
      return () => void (timer.cancelled = true)
    },
    advance(ms: number) {
      now += ms
      for (const timer of due.filter((t) => t.at <= now && !t.cancelled)) {
        timer.cancelled = true
        timer.run()
      }
    },
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

test('a full socket gets no live text, and its changes wait until it drains', async () => {
  const { db, close } = await databases.sqlite()
  const log = sqliteSyncLog(db)
  const wake = inProcessWake()
  const writer = syncWriter(log, wake)
  const timers = manualTimers()
  const server = createSyncServer({
    log,
    wake,
    rights: { canRead: async () => ok(true) },
    timers,
  })
  const received: HubMessage[] = []
  let buffered = 0
  const connection = server.accept('ana', 'index:ana', {
    send: (text) => received.push(JSON.parse(text) as HubMessage),
    bufferedAmount: () => buffered,
    close: () => {},
  })
  const kinds = () => received.map((m) => m.t)

  connection.receive(JSON.stringify({ t: 'open', attempt: 1, after: 0 }))
  await settle()
  expect(received).toEqual([{ t: 'changes', attempt: 1, changes: [] }])

  // Between the live limit and the change limit: changes pass, live text does not.
  buffered = defaultSyncServerOptions.liveHighWaterBytes + 1
  await writer.append('index:ana', [{ key: 'a', value: 1 }])
  await writer.live('index:ana', 'c', 0, 'dropped')
  await settle()
  expect(kinds()).toEqual(['changes', 'changes'])

  // Above the change limit, nothing passes until the socket drains.
  buffered = defaultSyncServerOptions.highWaterBytes + 1
  await writer.append('index:ana', [{ key: 'b', value: 2 }])
  await writer.append('index:ana', [{ key: 'c', value: 3 }])
  await settle()
  expect(kinds()).toEqual(['changes', 'changes'])

  buffered = 0
  timers.advance(defaultSyncServerOptions.drainRetryMs)
  await settle()
  await writer.live('index:ana', 'c', 7, ' sent')
  await settle()
  expect(received.slice(2)).toEqual([
    {
      t: 'changes',
      attempt: 1,
      changes: [
        { position: 2, key: 'b', op: 'put', value: 2 },
        { position: 3, key: 'c', op: 'put', value: 3 },
      ],
    },
    { t: 'live', attempt: 1, channel: 'c', offset: 7, text: ' sent' },
  ])
  connection.closed()
  await close()
})
