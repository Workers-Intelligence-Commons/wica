import { expect, test } from 'bun:test'
import { migrations } from '../src/migrations.ts'
import worker, { PersonObject } from '../src/worker.ts'

test('the worker module exposes fetch and the Durable Object of a person', () => {
  expect(typeof worker.fetch).toBe('function')
  expect(typeof PersonObject.prototype.alarm).toBe('function')
})

test('bundles one migration for each entry of the journal', () => {
  const names = migrations.journal.entries.map((e) => `m${String(e.idx).padStart(4, '0')}`)
  expect(Object.keys(migrations.migrations).toSorted()).toEqual(names)
})
