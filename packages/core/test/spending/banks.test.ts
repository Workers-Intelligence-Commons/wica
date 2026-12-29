// A bank as those who share it and spend from it live it (ADR 0089), over each way Wica is deployed,
// with invented providers.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { responsesText } from '../models/fake-net.ts'
import { PRICED_COST, spendingWorlds, type SpendingWorld } from '../fixtures/spending-world.ts'

setDefaultTimeout(60_000)

const KEY = 'sk-of-ada-never-told'
type Page = {
  id: string
  spent: number
  left: number
  asks: { person: string; credit: number; more: number }[]
  spenders: { person: string | null; spent: number }[]
}
type Item = { kind: string; text?: string }

let t: SpendingWorld
afterEach(() => t.close())

const ok = async (person: string, method: string, path: string, body?: unknown) => {
  const answer = await t.as(person, method, path, body)
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`)
  return answer.body as never
}
/** Ada's bank, on a key of hers. */
const bankOf = async (amount: number, perPerson: number | null = null): Promise<Page> => {
  await ok('ada', 'PUT', '/api/models/access/person/openai/key', { key: KEY })
  return ok('ada', 'POST', '/api/banks', { name: 'Friends', provider: 'openai', amount, perPerson })
}
const page = (bank: Page): Promise<Page> => ok('ada', 'GET', `/api/banks/${bank.id}`)
/** The token of a link to the thing. */
const linkOf = async (kind: string, id: string, bank?: string): Promise<string> => {
  const { token }: { token: string } = await ok('ada', 'POST', `/api/access/${kind}/${id}/links`, {
    level: 'use',
    ...(bank === undefined ? {} : { bank }),
  })
  return token
}
const made = async (person: string, name = 'Helper'): Promise<string> =>
  ((await ok(person, 'POST', '/api/agents', { name })) as { id: string }).id
const say = async (person: string, to: string, text = 'Hello.') => {
  await ok(person, 'POST', `/api/conversations/${to}/messages`, { text })
  await t.settle()
}
const failureIn = async (person: string, id: string): Promise<string | undefined> => {
  const { items }: { items: Item[] } = await ok(person, 'GET', `/api/conversations/${id}/messages`)
  const last = items.at(-1)
  return last?.kind === 'failure' ? last.text : undefined
}
const models = () => t.net.calls.filter(({ url }) => !url.endsWith('/embeddings'))

for (const [name, world] of Object.entries(spendingWorlds)) {
  describe(name, () => {
    test('a stranger opens the link of a bank, makes a Wicamarade and talks with it, on the key of its owner', async () => {
      t = await world({})
      const bank = await bankOf(1, 0.5)
      const opened = await t.opens('stranger', await linkOf('bank', bank.id))
      expect(opened).toMatchObject({ status: 200, body: { kind: 'bank' } })
      const agent = await made('stranger')
      await say('stranger', agent)
      expect(await failureIn('stranger', agent)).toBeUndefined()
      expect(models()).toHaveLength(1)
      const after = await page(bank)
      expect(after.spent).toBeCloseTo(PRICED_COST, 9)
      expect(after.spenders).toMatchObject([{ spent: PRICED_COST }])
      // What Ada spent is what the bank spent: it is her key.
      expect(await ok('ada', 'GET', '/api/me/spending')).toMatchObject({ spent: PRICED_COST })
      // The guest is told what is left for them, never what others spent.
      const { lent }: { lent: { left: number }[] } = await ok('stranger', 'GET', '/api/banks')
      expect(lent).toMatchObject([{ id: bank.id, left: 0.5 - PRICED_COST }])
      expect(JSON.stringify(lent)).not.toContain('spent')
      expect((await t.as('stranger', 'GET', `/api/banks/${bank.id}`)).status).toBe(404)
      expect(t.answers.join('\n')).not.toContain(KEY)
    })

    test('a stranger makes a Wicamarade by talking when a bank pays, and only then', async () => {
      t = await world({})
      const bank = await bankOf(0.5)
      const opening = (who: string) => t.as(who, 'POST', '/api/agents/new/conversation', {})
      await t.opens('stranger', await linkOf('bank', bank.id))
      const opened = (await ok('stranger', 'POST', '/api/agents/new/conversation', {})) as {
        conversation: { id: string }
        talks: boolean
      }
      expect(opened.talks).toBe(true)
      await say('stranger', opened.conversation.id)
      expect(models()).toHaveLength(1)
      expect((await page(bank)).spent).toBeCloseTo(PRICED_COST, 9)
      // Someone who came by the link of a room has nothing that pays for them.
      const room = await made('ada')
      await t.opens('visitor', await linkOf('agent', room))
      expect((await opening('visitor')).status).toBe(403)
      expect(await ok('visitor', 'GET', '/api/banks')).toMatchObject({ banks: [], lent: [] })
    })

    test('an empty bank stops the work, asks its owner, and one answer has the work go on', async () => {
      t = await world({})
      const bank = await bankOf(0.2)
      await t.opens('stranger', await linkOf('bank', bank.id))
      const agent = await made('stranger')
      // Each reply takes all it is let write.
      t.net.answer = (body) =>
        responsesText('Hello.', {
          input_tokens: 0,
          output_tokens: Number(body.max_output_tokens),
        })
      for (let i = 0; i < 9 && (await failureIn('stranger', agent)) === undefined; i++)
        await say('stranger', agent)
      expect(await failureIn('stranger', agent)).toContain('is empty')
      const [ask] = (await page(bank)).asks
      expect(ask).toMatchObject({ credit: 0.2, more: 0 })
      const calls = models().length
      await ok('ada', 'POST', `/api/banks/${bank.id}/asks/${ask!.person}`, { credit: ask!.credit })
      await t.settle()
      expect(models()).toHaveLength(calls + 1)
      expect(await failureIn('stranger', agent)).toBeUndefined()
      expect((await page(bank)).asks).toEqual([])
      // A second click, in another window, adds nothing.
      const again = await t.as('ada', 'POST', `/api/banks/${bank.id}/asks/${ask!.person}`, {
        credit: 1,
      })
      expect(again.status).toBe(404)
    })

    test('people who all ask at once never spend more than the bank holds', async () => {
      t = await world({})
      const amount = 0.1
      const bank = await bankOf(amount)
      const token = await linkOf('bank', bank.id)
      const rooms: [string, string][] = []
      for (let i = 0; i < 6; i++) {
        const who = `stranger${i}`
        await t.opens(who, token)
        for (const helper of ['One', 'Two']) rooms.push([who, await made(who, helper)])
      }
      t.net.answer = (body) =>
        responsesText('Hello.', {
          input_tokens: 0,
          output_tokens: Number(body.max_output_tokens),
        })
      await Promise.all(
        rooms.map(([who, id]) =>
          ok(who, 'POST', `/api/conversations/${id}/messages`, { text: 'Hi.' }),
        ),
      )
      await t.settle()
      const { spent, left } = await page(bank)
      expect(models().length).toBeGreaterThan(0)
      expect(spent).toBeGreaterThan(0)
      expect(spent).toBeLessThanOrEqual(amount)
      expect(left).toBeCloseTo(amount - spent, 9)
    })

    for (const [how, end] of [
      ['the bank is removed', (bank: Page) => ok('ada', 'DELETE', `/api/banks/${bank.id}`)],
      ['its owner blocks whoever spends', () => ok('ada', 'PUT', '/api/blocks/bob')],
      ['the key is removed', () => ok('ada', 'DELETE', '/api/models/access/person/openai')],
    ] as const)
      test(`a reply under way stops once ${how}`, async () => {
        t = await world({})
        const bank = await bankOf(5)
        await t.ports.access.give('bank', bank.id, {
          to: { kind: 'person', personId: 'bob' },
          level: 'use',
          givenBy: 'ada',
          givenAt: new Date(),
        })
        const agent = await made('bob')
        const started = Promise.withResolvers<void>()
        let cut = false
        t.net.answer = () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(
                  new TextEncoder().encode(
                    'data: {"type":"response.output_text.delta","delta":"Once"}\n\n',
                  ),
                )
                started.resolve()
              },
              cancel() {
                cut = true
              },
            }),
            { headers: { 'content-type': 'text/event-stream' } },
          )
        await ok('bob', 'POST', `/api/conversations/${agent}/messages`, { text: 'Tell me.' })
        await started.promise
        await end(bank)
        await t.settle()
        expect(cut).toBe(true)
        delete t.net.answer
        const calls = models().length
        await t.as('bob', 'POST', `/api/conversations/${agent}/messages`, { text: 'Again.' })
        await t.settle()
        expect(models()).toHaveLength(calls)
      })

    test('a Wicamarade shared with a bank that pays is held to it, and its owner is not', async () => {
      t = await world({})
      const bank = await bankOf(0.2)
      const token = await linkOf('agent', t.agent, bank.id)
      await t.opens('stranger', token)
      t.net.answer = (body) =>
        responsesText('Hello.', {
          input_tokens: 0,
          output_tokens: Number(body.max_output_tokens ?? 1_000),
        })
      await say('stranger', t.agent)
      expect((await page(bank)).spent).toBeGreaterThan(0)
      for (let i = 0; i < 9 && (await failureIn('ada', t.agent)) === undefined; i++)
        await say('stranger', t.agent)
      const calls = models().length
      await say('stranger', t.agent, 'Again.')
      expect(models()).toHaveLength(calls)
      // Ada talks with it on her own key.
      await say('ada', t.agent)
      expect(await failureIn('ada', t.agent)).toBeUndefined()
      expect(models()).toHaveLength(calls + 1)
    })

    test('blocking someone stops what they spend, also where the organization shares what the bank pays for', async () => {
      t = await world({})
      const bank = await bankOf(1)
      await t.ports.access.give('agent', t.agent, {
        to: { kind: 'organization', organizationId: 'acme' },
        level: 'use',
        givenBy: 'ada',
        givenAt: new Date(),
        paidBy: { bankId: bank.id },
      })
      await say('bob', t.agent)
      const { spent } = await page(bank)
      expect(spent).toBeCloseTo(PRICED_COST, 9)
      await ok('ada', 'PUT', '/api/blocks/bob')
      const calls = models().length
      await t.as('bob', 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Again.' })
      await t.settle()
      expect(models()).toHaveLength(calls)
      expect((await page(bank)).spent).toBe(spent)
    })

    test('what was spent stays for whoever paid when who spent it is erased, without their name', async () => {
      t = await world({})
      const bank = await bankOf(1)
      await t.opens('stranger', await linkOf('bank', bank.id))
      await say('stranger', await made('stranger'))
      const { spenders } = await page(bank)
      await ok('ada', 'DELETE', `/api/admin/accounts/${spenders[0]!.person}`)
      expect(await page(bank)).toMatchObject({
        spent: PRICED_COST,
        spenders: [{ person: null, spent: PRICED_COST }],
      })
    })
  })
}
