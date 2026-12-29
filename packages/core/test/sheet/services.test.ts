// ADR 0102 on the whole of Wica: a person and their Wicamarade keep the steps of a long errand on
// the same sheet at once, and only those who may see the room read it or change it.

import { afterEach, expect, test } from 'bun:test'
import type { SheetResult, SheetView } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { keepAlone, share } from '../share.ts'

let t: Whole
afterEach(() => t.close())

let calls = 0
const asAgent = async (id: string, service: string, input: object) =>
  t.wica.services.call(await t.caller(id, `sheet-${++calls}`), service, input)
const as = (person: string) => (service: string, input: object) =>
  t.wica.services.byPerson(asPerson(person), service, input as never)
const sheetOf = async (answer: Promise<unknown>): Promise<SheetView> => {
  const got = await answer
  if (got instanceof Refusal) throw new Error(`${got.error} ${got.reason}`)
  return (got as SheetResult).sheet!
}
const error = (answer: unknown) => (answer instanceof Refusal ? answer.error : 'done')
const names = ({ steps }: SheetView) => steps.map(({ name }) => name)

/** The sheet the first Wicamarade hung, with two steps. */
async function hung() {
  t = await whole()
  const made = await asAgent(t.agent, 'add_steps', {
    title: 'The move',
    steps: [{ name: 'Sign the lease' }, { name: 'Pack', description: 'Boxes are in the cellar.' }],
  })
  expect(made.type).toBe('done')
  return sheetOf(as('ada')('read_sheet', { conversation: t.agent }))
}

test('the person ticks and adds on the sheet their Wicamarade hung, which reads both', async () => {
  const { steps } = await hung()
  const conversation = t.agent
  await sheetOf(as('ada')('change_step', { conversation, step: steps[0]!.id, state: 'done' }))
  await sheetOf(
    as('ada')('add_steps', {
      conversation,
      steps: [{ name: 'Call the movers' }],
      before: steps[1]!.id,
    }),
  )
  const read = await asAgent(t.agent, 'read_sheet', {})
  const { sheet } = (read as { value: SheetResult }).value
  expect(names(sheet!)).toEqual(['Sign the lease', 'Call the movers', 'Pack'])
  expect(sheet!.steps.map(({ state }) => state)).toEqual(['done', 'to_do', 'to_do'])
  expect(sheet!.steps[0]!.doneAt).not.toBeNull()
  expect(sheet!.steps.map(({ by }) => by.kind)).toEqual(['agent', 'person', 'agent'])
})

test('changes made at the same moment are all kept', async () => {
  const { steps } = await hung()
  const conversation = t.agent
  await Promise.all([
    ...Array.from({ length: 6 }, (_, i) =>
      sheetOf(as('ada')('add_steps', { conversation, steps: [{ name: `mine ${i}` }] })),
    ),
    asAgent(t.agent, 'change_step', { step: steps[1]!.id, state: 'waits_for_person' }),
    sheetOf(as('ada')('change_step', { conversation, step: steps[0]!.id, state: 'done' })),
  ])
  const sheet = await sheetOf(as('ada')('read_sheet', { conversation }))
  for (let i = 0; i < 6; i++) expect(names(sheet)).toContain(`mine ${i}`)
  expect(sheet.steps.slice(0, 2).map(({ state }) => state)).toEqual(['done', 'waits_for_person'])
})

test('a sheet taken down is off the wall, and comes back as it was', async () => {
  const before = await hung()
  const conversation = t.agent
  const ada = as('ada')
  await ada('take_down_sheet', { conversation })
  expect(await ada('read_sheet', { conversation })).toEqual({ sheet: null })
  expect(error(await ada('change_step', { conversation, step: before.steps[0]!.id }))).toBe(
    'UnknownThing',
  )
  expect(await sheetOf(ada('put_back_sheet', { conversation }))).toEqual(before)
})

test('a step shows only things of the shelf of its own room', async () => {
  await hung()
  const ada = as('ada')
  const put = async (conversation: string) =>
    ((await ada('write_on_shelf', { conversation, name: 'Lease', text: 'x' })) as { id: string }).id
  const here = await put(t.agent)
  const elsewhere = await put(t.other)
  const add = (things: string[]) =>
    ada('add_steps', { conversation: t.agent, steps: [{ name: 'Read it', things }] })
  expect(error(await add([elsewhere]))).toBe('UnknownThing')
  expect((await sheetOf(add([here]))).steps.at(-1)!.things).toEqual([here])
})

test('someone who may not see the room gets nothing of its sheet, before and after it was shared', async () => {
  const { steps } = await hung()
  const conversation = t.agent
  const bob = as('bob')
  const attempts = [
    ['read_sheet', {}],
    ['add_steps', { title: 'Mine', steps: [{ name: 'x' }] }],
    ['change_step', { step: steps[0]!.id, state: 'done' }],
    ['remove_step', { step: steps[0]!.id }],
    ['take_down_sheet', {}],
    ['put_back_sheet', {}],
  ] as const
  const nothing = async () => {
    for (const [service, input] of attempts)
      expect(error(await bob(service, { conversation, ...input }))).toBe('UnknownConversation')
  }
  await nothing()
  await share(t.ports, 'ada', 'agent', conversation)
  expect(names(await sheetOf(bob('read_sheet', { conversation })))).toHaveLength(2)
  await keepAlone(t.ports, 'agent', conversation)
  await nothing()
  expect(names(await sheetOf(as('ada')('read_sheet', { conversation })))).toHaveLength(2)
})

test('what someone else writes on the sheet stays theirs, also in the answer of the person', async () => {
  const { steps } = await hung()
  const conversation = t.agent
  await share(t.ports, 'ada', 'agent', conversation)
  const [ada, bob] = [as('ada'), as('bob')]
  const waits = { name: 'Send Bob the keys', state: 'waits_for_person' }
  const theirs = (await sheetOf(bob('add_steps', { conversation, steps: [waits] }))).steps.at(-1)!
  expect(theirs.by).toMatchObject({ kind: 'person', id: 'bob', name: expect.any(String) })
  const byOf = async (step: string, changed: Promise<unknown>) =>
    (await sheetOf(changed)).steps.find(({ id }) => id === step)!.by.id
  const change = (who: typeof ada, step: string, words: object) =>
    byOf(step, who('change_step', { conversation, step, ...words }))
  // Correcting a part of it makes nobody else the author of the rest.
  expect(await change(ada, theirs.id, { description: 'Tomorrow.' })).toBe('bob')
  expect(await change(bob, steps[1]!.id, { description: 'Give the boxes to Bob.' })).toBe('bob')
  expect(await change(bob, steps[0]!.id, { state: 'done' })).toBe(t.agent)

  const answers = async (step: string, text: string) => {
    expect(error(await ada('send_to_conversation', { conversation, text, step }))).toBe('done')
    await t.settle()
    const said = (await t.itemsOf(conversation)).findLast(({ kind }) => kind === 'message')!
    return (said.meta as { wake: { askedBy?: string[] } }).wake.askedBy
  }
  expect(await answers(theirs.id, 'Step 3 is done.')).toEqual(['bob'])
  expect(await answers(steps[0]!.id, 'Step 1 is done.')).toBeUndefined()
})
