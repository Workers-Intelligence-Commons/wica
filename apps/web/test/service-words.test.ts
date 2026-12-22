// A Wicamarade can use every service of Wica (ADR 0056), and the person reads what it does: each
// service has its words, so none shows the name the code gives it.

import { afterAll, expect, test } from 'bun:test'
import { whole } from '../../../packages/wica/test/fixtures/whole-wica.ts'
import { SERVICE_WORDS } from '../src/conversation/service-words.ts'

const wica = await whole()
afterAll(() => wica.close())

test('every service a Wicamarade can call has words for the person, and no other', () => {
  // A change of permission is only proposed, in the words of the proposal itself.
  const called = [...wica.wica.services.all.values()]
    .filter(({ kind }) => kind !== 'permission' && kind !== 'answer')
    .map(({ name }) => name)
  expect(Object.keys(SERVICE_WORDS).toSorted()).toEqual(called.toSorted())
})
