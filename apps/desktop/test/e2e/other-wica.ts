// Another Wica, served in this process behind an address that can be cut: a Wicamarade there calls
// the tool a message names, so that a test asks of the computer what an agent would.

import { join } from 'node:path'
import { createServer, connect, type Socket } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tickForever } from '@workers-intelligence-commons/wica-core'
import { testModel } from '../../../../packages/core/src/models/test-provider.ts'
import { conversationStream } from '@workers-intelligence-commons/wica-client'
import { launchUrl } from '../../src/engine/local-record.ts'
import { startLocalServer } from '../fixtures.ts'
import { eventually } from './application.ts'

const web = join(import.meta.dir, '../../../web/dist')

export type OtherWica = Awaited<ReturnType<typeof otherWica>>

export async function otherWica() {
  const wica = await startLocalServer({
    model: testModel('tools', { namedCalls: true, delayMs: 0 }),
    web,
  })
  const stopTicking = tickForever(wica.agents, { now: () => new Date(), maxWaitMs: 500 })
  const through = new Set<Socket>()
  let cut = false
  const door = createServer((from) => {
    if (cut) return from.destroy()
    const to = connect(Number(new URL(wica.url).port), '127.0.0.1')
    for (const [one, other] of [
      [from, to],
      [to, from],
    ] as const) {
      through.add(one)
      one.on('error', () => other.destroy())
      one.on('close', () => {
        through.delete(one)
        other.destroy()
      })
      one.pipe(other)
    }
  })
  await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(door.address() as AddressInfo).port}`
  const client = wica.client()
  const made = await client.createAgent({ name: 'Rosa', toolMode: 'fixed' })
  if (!made.ok) throw new Error(JSON.stringify(made))
  const agent = made.value

  type Row = { readonly kind?: string; readonly id?: string } & Readonly<Record<string, unknown>>
  const rows = async (journal = agent.journal): Promise<Row[]> => {
    const read = await client.read(conversationStream(journal), null)
    if (!read.ok || read.value.kind !== 'reload') throw new Error('unreadable conversation')
    return read.value.entries.map((it) => (it.value as { item?: Row }).item ?? (it.value as Row))
  }

  return {
    url,
    /** The address that signs the person in, as their email would. */
    signIn: launchUrl({ ...wica.record, url }),
    client,
    /** How many things the conversation of `journal` holds. */
    lengthOf: async (journal: string) => (await rows(journal)).length,
    /** The person allows, in their browser, the program that gave `address`: the code it asks for. */
    async allows(address: string): Promise<string> {
      const consent = (await fetch(address, { redirect: 'manual' })).headers.get('location')
      const request = new URL(consent ?? '', url).searchParams.get('request')
      const decided = await fetch(`${url}/oauth/requests/${request}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: wica.cookie },
        body: JSON.stringify({ approve: true }),
      })
      const { redirect } = (await decided.json()) as { redirect: string }
      return new URL(redirect).searchParams.get('code') ?? ''
    },
    machines: async () => {
      const read = await client.machines()
      return read.ok ? read.value.machines : []
    },
    /** Cuts the network between the computer and this Wica, or brings it back. */
    cut(it: boolean) {
      cut = it
      if (it) for (const one of through) one.destroy()
    },
    /** What the Wicamarade answers after it called `tool`, which its person allows there. */
    async calls(tool: string, input: Readonly<Record<string, unknown>>): Promise<string> {
      const before = new Set((await rows()).map(({ id }) => id))
      const sent = await client.send(agent.id, {
        parts: [{ type: 'text', text: JSON.stringify({ tool, input }) }],
      } as Parameters<typeof client.send>[1])
      if (!sent.ok) throw new Error(JSON.stringify(sent))
      return eventually(
        `the answer to ${tool}`,
        async () => {
          const fresh = (await rows()).filter(({ id }) => !before.has(id))
          const pending = fresh.find((it) => it.kind === 'permission' && it['answer'] === 'pending')
          const settled = fresh.some(
            (it) =>
              it.kind === 'permission' &&
              it['callId'] === pending?.['callId'] &&
              it['answer'] !== 'pending',
          )
          if (pending !== undefined && !settled)
            await client.decide(agent.id, {
              callId: String(pending['callId']),
              decision: { answer: 'allow' },
            } as Parameters<typeof client.decide>[1])
          const reply = fresh.find(
            (it) => it.kind === 'text' && String(it['text']).startsWith('The tool answered'),
          )
          return reply === undefined ? null : String(reply['text'])
        },
        40_000,
      )
    },
    async stop() {
      stopTicking()
      for (const one of through) one.destroy()
      await new Promise<void>((resolve) => door.close(() => resolve()))
      await wica.stop()
    },
  }
}
