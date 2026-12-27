// What two of Wica's processes make of silence between them (ADR 0047): a process that stood still
// does not take the time it lost for the others' silence, and one that forgets another tells it, so
// that no request waits for an end that never comes. The notifications are in memory, so that each
// test decides who hears whom; the conformance suite runs the same links on Postgres.

import { expect, test } from 'bun:test'
import {
  type PostgresNotifications,
  postgresLinks,
} from '../src/machines/adapters/postgres-notify/links.ts'
import type { MachineConnection } from '../src/machines/port.ts'

const PRESENCE_MS = 40
const CHUNK = new Uint8Array(64 * 1024)
const CHUNKS = 40

/** One channel shared by processes; `deaf` names the ones that hear nothing for now. */
function bus() {
  const listeners = new Map<string, (payload: string) => void>()
  const deaf = new Set<string>()
  return {
    deaf,
    as: (name: string): PostgresNotifications => ({
      listen: async (_channel, onPayload) => {
        listeners.set(name, onPayload)
        return async () => void listeners.delete(name)
      },
      notify: async (_channel, payload) => {
        await Bun.sleep(0)
        for (const [to, hear] of listeners) if (!deaf.has(to)) hear(payload)
      },
    }),
  }
}

/** A machine that answers any request with `CHUNKS` chunks. */
function machine(): MachineConnection {
  let sent = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(CHUNK)
      if (++sent === CHUNKS) controller.close()
    },
  })
  return {
    machineId: 'm1',
    call: async () => ({ content: [] }),
    forward: async () => ({
      ok: true,
      value: { status: 200, statusText: 'OK', headers: [], body },
    }),
    pushLocalServers: () => undefined,
    close: () => undefined,
  } as unknown as MachineConnection
}

async function asked() {
  const { deaf, as } = bus()
  const holding = await postgresLinks(as('holding'), { presenceMs: PRESENCE_MS })
  const calling = await postgresLinks(as('calling'), { presenceMs: PRESENCE_MS })
  if (!holding.ok || !calling.ok) throw new Error('the links did not start')
  holding.value.links.attach(machine())
  while (!(await calling.value.links.online('m1').then((o) => o.ok && o.value))) await Bun.sleep(5)
  const answer = await calling.value.links.forward('m1', {
    method: 'GET',
    url: 'http://127.0.0.1/',
    headers: [],
    redirect: 'follow',
    body: null,
  })
  if (!answer.ok) throw new Error(answer.failure._tag)
  return {
    deaf,
    /** The bytes of the whole body, or `failed` once it breaks. */
    read: () =>
      new Response(answer.value.body).arrayBuffer().then(
        (bytes) => bytes.byteLength,
        () => 'failed' as const,
      ),
    close: async () => {
      await calling.value.close()
      await holding.value.close()
    },
  }
}

test('a request goes on after the computer stood still for longer than a silence lasts', async () => {
  const { read, close } = await asked()
  const until = Date.now() + 8 * PRESENCE_MS
  while (Date.now() < until);
  expect(await read()).toBe(CHUNKS * CHUNK.length)
  await close()
})

test('a request fails, rather than wait for ever, when the process that holds the machine forgot who asked', async () => {
  const { deaf, read, close } = await asked()
  // The holder hears nobody, while the one that asked still hears that the holder is alive.
  deaf.add('holding')
  await Bun.sleep(6 * PRESENCE_MS)
  deaf.delete('holding')
  expect(await read()).toBe('failed')
  await close()
})
