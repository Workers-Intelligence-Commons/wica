// A misspelt field in what is allowed, or for whom, is refused rather than left out: without it, the
// change would reach more than was meant (ADR 0082, 0084).

import { afterEach, expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

let t: Whole
afterEach(async () => {
  await t.settle()
  await t.close()
})

test('every change of an answer or of an access refuses a field it does not know', async () => {
  t = await whole()
  const changes = [...t.wica.services.all.values()].filter(({ kind }) => kind === 'permission')
  expect(changes.map(({ name }) => name)).toEqual(
    expect.arrayContaining(['set_permission', 'give_access', 'take_access', 'set_agent_grants']),
  )
  const kept: string[] = []
  for (const { name } of changes) {
    const answer = await t.wica.services.byPerson(asPerson('ada'), name, { unheardOf: 'x' })
    if (!(answer instanceof Refusal && /unheardOf/u.test(answer.reason ?? ''))) kept.push(name)
  }
  expect(kept).toEqual([])
})

test('an answer whose tool is misspelt changes nothing', async () => {
  t = await whole()
  const answers = () => t.ports.permissions.at({ kind: 'person', personId: 'ada' })
  const before = await answers()
  const badly = { level: 'person', tol: 'delete_skill', answer: 'yolo' }
  expect(await t.wica.services.byPerson(asPerson('ada'), 'set_permission', badly)).toMatchObject({
    error: 'InvalidRequest',
  })
  expect(await answers()).toEqual(before)
})
