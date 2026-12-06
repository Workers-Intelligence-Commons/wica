import { expect, test } from 'bun:test'
import { migrations } from '../src/migrations.ts'

test('bundles one migration for each entry of the journal', () => {
  const names = migrations.journal.entries.map((e) => `m${String(e.idx).padStart(4, '0')}`)
  expect(Object.keys(migrations.migrations).toSorted()).toEqual(names)
})
