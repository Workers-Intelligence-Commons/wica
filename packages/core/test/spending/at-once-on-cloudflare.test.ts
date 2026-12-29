// A bank and those who spend it live in different places on Cloudflare: the bank in D1, and each
// person's Wicamarades in a Durable Object of their own (ADR 0089). Here they are real ones, as far as
// Miniflare runs them, and all of them ask at the same instant.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { acquainted } from '../fixtures/contacts.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { wicaInMiniflare } from '../fixtures/wica-in-miniflare.ts'
import { responsesText } from '../models/fake-net.ts'

// Seven accounts and as many Durable Objects start in Miniflare, then six replies of 1.5 s are waited for.
setDefaultTimeout(120_000)

const PEOPLE = ['bob', 'cleo', 'dan', 'eve', 'fay', 'gus']
const AMOUNT = 0.2

test('people whose Wicamarades live apart never spend more of a bank than it holds', async () => {
  let asked = 0
  // Each reply takes all it is let write, and none ends before the others had time to begin.
  const wica = await wicaInMiniflare(async (body) => {
    asked++
    await Bun.sleep(1500)
    return responsesText('Hello.', {
      input_tokens: 0,
      output_tokens: Number(body.max_output_tokens),
    })
  })
  try {
    const headers = new Map<string, Record<string, string>>()
    for (const person of ['ada', ...PEOPLE])
      // oxlint-disable-next-line no-await-in-loop -- One account after the other.
      headers.set(person, await arrive(wica.ports.auth, person))
    const does = async (person: string, method: string, path: string, body?: unknown) => {
      const { status, text } = await wica.fetch(path, {
        method,
        headers: { ...headers.get(person), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      if (status >= 300) throw new Error(`${method} ${path}: ${status} ${text}`)
      return (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
    }
    await does('ada', 'PUT', '/api/models/access/person/openai/key', { key: 'sk-of-ada' })
    const { id } = await does('ada', 'POST', '/api/banks', {
      name: 'Friends',
      provider: 'openai',
      amount: AMOUNT,
    })
    const rooms: { readonly person: string; readonly room: string }[] = []
    for (const person of PEOPLE) {
      /* oxlint-disable no-await-in-loop -- As above. */
      await acquainted(wica.ports, 'ada', person)
      await does('ada', 'PUT', `/api/access/bank/${id}`, {
        with: { kind: 'person', id: person },
        level: 'use',
      })
      const { id: room } = await does(person, 'POST', '/api/agents', { name: 'Helper' })
      await does(person, 'PUT', `/api/banks/payers/${room}`, { bank: id })
      rooms.push({ person, room: String(room) })
      /* oxlint-enable no-await-in-loop */
    }
    await Promise.all(
      rooms.map(({ person, room }) =>
        does(person, 'POST', `/api/conversations/${room}/messages`, { text: 'Hi.' }),
      ),
    )
    // Each of them ends with a reply or with why there is none.
    for (const { person, room } of rooms)
      for (let tries = 0; ; tries++) {
        // oxlint-disable-next-line no-await-in-loop -- It waits.
        const said = JSON.stringify(
          await does(person, 'GET', `/api/conversations/${room}/messages`),
        )
        if (/Hello\.|is empty|too little left/u.test(said)) break
        if (tries > 300) throw new Error(`nothing came to ${person}: ${said}`)
        // oxlint-disable-next-line no-await-in-loop -- It waits.
        await Bun.sleep(100)
      }
    const { spent, left } = (await does('ada', 'GET', `/api/banks/${id}`)) as {
      spent: number
      left: number
    }
    expect(asked).toBeGreaterThan(0)
    expect(asked).toBeLessThan(PEOPLE.length)
    expect(spent).toBeGreaterThan(0)
    expect(spent).toBeLessThanOrEqual(AMOUNT)
    expect(left).toBeCloseTo(AMOUNT - spent, 9)
  } finally {
    await wica.close()
  }
})
