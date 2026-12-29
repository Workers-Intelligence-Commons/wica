// A bank as those who share it and spend from it live it (ADR 0089), over each way Wica is deployed,
// with invented providers.

import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { accessStore } from '../../src/authz/adapters/access.ts'
import { responsesText } from '../models/fake-net.ts'
import { modelAccessId } from '../../src/authz/port.ts'
import {
  callsTool,
  HOUSE,
  PRICED,
  PRICED_COST,
  spendingWorlds,
  type SpendingWorld,
  warmUp,
  WARM_UP_MS,
} from '../fixtures/spending-world.ts'

const KEY = 'sk-of-ada-never-told'
type Page = {
  id: string
  spent: number
  left: number
  asks: { person: string; credit: number; more: number }[]
  spenders: { person: string | null; spent: number }[]
}
type Item = { kind: string; text?: string }

beforeAll(warmUp, WARM_UP_MS)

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

/** Has the next replies begin and never end; whether one was cut. */
const endless = () => {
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
  return { started: started.promise, isCut: () => cut }
}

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

    test('a limit is refused, with the reason, on a Wicamarade another key pays for', async () => {
      t = await world({ settings: { model: { baseUrl: HOUSE, model: 'house' } as never } })
      const limits = (
        person: string,
        agent: string,
        cap: unknown = { kind: 'amount', amount: 1 },
      ) => t.as(person, 'PUT', `/api/agents/${agent}/budget`, { cap })
      // This Wica pays for its own model.
      const refused = await limits('ada', t.agent)
      expect(refused).toMatchObject({ status: 400 })
      expect(JSON.stringify(refused.body)).toContain('This Wica pays')
      // Taking a limit away is never refused.
      expect((await limits('ada', t.agent, null)).status).toBeLessThan(300)
      const bank = await bankOf(1)
      await ok('ada', 'PUT', `/api/banks/payers/${t.agent}`, { bank: bank.id })
      expect((await limits('ada', t.agent)).status).toBeLessThan(300)
      await t.opens('stranger', await linkOf('bank', bank.id))
      const theirs = await limits('stranger', await made('stranger'))
      expect(theirs).toMatchObject({ status: 400 })
      expect(JSON.stringify(theirs.body)).toContain('Someone else pays')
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
      expect(await failureIn('stranger', agent)).toMatch(/is empty|too little left/u)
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
      const amount = 0.05
      const bank = await bankOf(amount)
      const token = await linkOf('bank', bank.id)
      const rooms: [string, string][] = []
      for (let i = 0; i < 3; i++) {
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
      // Without the bank, all of them together would have spent more than it holds.
      expect((spent / models().length) * rooms.length).toBeGreaterThan(amount)
      expect(spent).toBeLessThanOrEqual(amount)
      expect(left).toBeCloseTo(amount - spent, 9)
    })

    for (const [how, end] of [
      ['the bank is removed', (bank: Page) => ok('ada', 'DELETE', `/api/banks/${bank.id}`)],
      ['its owner blocks whoever spends', () => ok('ada', 'PUT', '/api/blocks/bob')],
      ['the key is removed', () => ok('ada', 'DELETE', '/api/models/access/person/openai')],
      [
        'a directory deactivates its owner',
        () => t.ports.auth.people.setDeactivated('ada', { at: new Date(), by: 'scim' }),
      ],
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
        const { started, isCut } = endless()
        await ok('bob', 'POST', `/api/conversations/${agent}/messages`, { text: 'Tell me.' })
        await started
        await end(bank)
        await t.settle()
        expect(isCut()).toBe(true)
        delete t.net.answer
        const calls = models().length
        await t.as('bob', 'POST', `/api/conversations/${agent}/messages`, { text: 'Again.' })
        await t.settle()
        expect(models()).toHaveLength(calls)
      })

    for (const [how, end] of [
      ['taken away', () => ok('ada', 'DELETE', '/api/models/access/person/openai')],
      [
        'of someone a directory deactivates',
        () => t.ports.auth.people.setDeactivated('ada', { at: new Date(), by: 'scim' }),
      ],
    ] as const)
      test(`a key shared without a bank stops paying once it is ${how}`, async () => {
        t = await world({})
        await ok('ada', 'PUT', '/api/models/access/person/openai/key', { key: KEY })
        const id = modelAccessId({ kind: 'person', personId: 'ada' }, 'openai')
        await t.ports.access.give('model', id, {
          to: { kind: 'person', personId: 'bob' },
          level: 'use',
          givenBy: 'ada',
          givenAt: new Date(),
        })
        const agent = await made('bob')
        const { started, isCut } = endless()
        const send = { text: 'Tell me.', model: PRICED }
        await ok('bob', 'POST', `/api/conversations/${agent}/messages`, send)
        await started
        await end()
        await t.settle()
        expect(isCut()).toBe(true)
        const calls = models().length
        await t.as('bob', 'POST', `/api/conversations/${agent}/messages`, send)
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

    test('what is shared further from an access a bank pays for stays paid by that bank', async () => {
      t = await world({})
      const bank = await bankOf(1)
      const gives = (to: string, givenBy: string) =>
        t.ports.access.give('agent', t.agent, {
          to: { kind: 'person', personId: to },
          level: 'manage',
          givenBy,
          givenAt: new Date(),
          ...(givenBy === 'ada' ? { paidBy: { bankId: bank.id } } : { fromAccess: true as const }),
        })
      await t.as('cleo', 'GET', '/api/banks')
      await gives('bob', 'ada')
      await gives('cleo', 'bob')
      // Two who share it with each other are held to it all the same.
      await gives('bob', 'cleo')
      const linkBy = async (who: string) =>
        (
          (await ok(who, 'POST', `/api/access/agent/${t.agent}/links`, { level: 'use' })) as {
            token: string
          }
        ).token
      await t.opens('near', await linkBy('bob'))
      await t.opens('far', await linkBy('cleo'))
      let calls = 0
      for (const who of ['near', 'far', 'cleo']) {
        await say(who, t.agent)
        expect(models()).toHaveLength(++calls)
        expect((await page(bank)).spent).toBeCloseTo(calls * PRICED_COST, 9)
      }
      // The access it came from ends an instant before what was shared from it: no key pays meanwhile.
      for (const givenBy of ['ada', 'cleo'])
        await t.ports.access.take('agent', t.agent, { kind: 'person', personId: 'bob' }, givenBy)
      await t.as('cleo', 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Between.' })
      await t.settle()
      expect(models()).toHaveLength(calls)
      await gives('bob', 'ada')
      // Once the bank is gone, nobody they brought spends the key of its owner.
      await ok('ada', 'DELETE', `/api/banks/${bank.id}`)
      for (const who of ['near', 'far', 'cleo', 'bob'])
        await t.as(who, 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Again.' })
      await t.settle()
      expect(models()).toHaveLength(calls)
    })

    test('whoever loses the room between two steps of a reply never has the key pay the next', async () => {
      t = await world({})
      const bank = await bankOf(1)
      await t.as('bob', 'GET', '/api/banks')
      const bob = { kind: 'person', personId: 'bob' } as const
      await t.ports.access.give('agent', t.agent, {
        to: bob,
        level: 'use',
        givenBy: 'ada',
        givenAt: new Date(),
        paidBy: { bankId: bank.id },
      })
      // Nobody is told of it, as when the word of it is late.
      const silent = accessStore(t.db)
      t.net.before = async () => {
        await silent.take('agent', t.agent, bob, 'ada')
      }
      t.net.answer = () => (models().length > 1 ? undefined : callsTool('current_time', {}))
      await say('bob', t.agent)
      await t.settle()
      const { spent } = await ok('ada', 'GET', '/api/me/spending')
      expect(spent).toBeCloseTo((await page(bank)).spent, 9)
    })

    test('who talks on a bank stays on it, whoever else talks there on the key of its owner', async () => {
      t = await world({})
      const bank = await bankOf(1)
      await t.ports.access.give('agent', t.agent, {
        to: { kind: 'person', personId: 'bob' },
        level: 'use',
        givenBy: 'ada',
        givenAt: new Date(),
      })
      await t.opens('stranger', await linkOf('agent', t.agent, bank.id))
      await say('stranger', t.agent)
      expect((await page(bank)).spent).toBeCloseTo(PRICED_COST, 9)
      await say('bob', t.agent)
      expect(models()).toHaveLength(2)
      expect((await page(bank)).spent).toBeCloseTo(PRICED_COST, 9)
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
