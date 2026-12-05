import { expect, test } from 'bun:test'
import { localHub } from '../src/local-hub.ts'

test('composes the local hub on an in-memory SQLite database', () => {
  expect(typeof localHub(':memory:', 'launch-token').fetch).toBe('function')
})
