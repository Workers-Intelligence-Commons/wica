// A notification goes where its person says, so its connection never reaches the network of the server,
// also when the name of the place answers otherwise once it was checked.

import { expect, test } from 'bun:test'
import { notificationChannels } from '@workers-intelligence-commons/wica-core/platform/notifications'
import { publicOnlyFetch } from '@workers-intelligence-commons/wica-core/platform/public-fetch'
import { checkedFetch } from '../../src/node/checked-fetch.ts'

const here = [{ address: '127.0.0.1', family: 4 }]
const notification = { title: 'Hi', text: 'A word.', urgency: 'normal' } as const

async function sent(allows?: (address: string) => boolean) {
  const got: string[] = []
  const inside = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      got.push(await request.text())
      return new Response(null, { status: 204 })
    },
  })
  try {
    const outward = publicOnlyFetch({
      // The name is public when it is checked, and of this computer when it is connected to.
      resolve: async () => ['93.184.215.14'],
      fetch: checkedFetch((_name, done) => done(null, here), allows),
    })
    const [ntfy] = notificationChannels({ now: () => new Date(), outward })
    const target = { channel: 'ntfy', server: `http://push.test:${inside.port}`, topic: 't' }
    const done = await ntfy!.send(target as never, notification as never, [])
    return { ok: done.ok, got }
  } finally {
    await inside.stop(true)
  }
}

test('a notification never connects to an address of the network of the server', async () => {
  expect(await sent()).toEqual({ ok: false, got: [] })
  // The same place, once its address may be reached, gets it.
  expect(await sent(() => true)).toEqual({ ok: true, got: ['A word.'] })
})
