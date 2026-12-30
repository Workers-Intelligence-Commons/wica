// Undoing the look of a Wicamarade (ADR 0108): a page undoes the change it shows, and never a newer
// one that the person did not see.

import { afterEach, expect, test } from 'bun:test'
import type { LookView } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

let t: Whole
afterEach(async () => {
  await t.settle()
  await t.close()
})

test('a change is undone only while it is the last one', async () => {
  t = await whole()
  const run = (service: string, input: object = {}) =>
    t.wica.services.byPerson(asPerson('ada'), service, { agent: t.agent, ...input })
  const shown = (await run('decorate_room', { wall: 'red' })) as LookView
  // The next change is made at another moment.
  await Bun.sleep(2)
  const newer = (await run('decorate_room', { wall: 'ochre' })) as LookView

  const refused = await run('undo_look', { change: shown.changed!.at })
  expect(refused).toBeInstanceOf(Refusal)
  expect((refused as Refusal).error).toBe('Changed')
  expect(await run('read_look')).toMatchObject({ room: { wall: 'ochre' } })
  expect(await run('undo_look', { change: newer.changed!.at })).toMatchObject({
    room: { wall: 'red' },
  })
})
