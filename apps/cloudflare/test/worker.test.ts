import { expect, test } from 'bun:test'
import worker from '../src/worker.ts'

test('the worker module loads and exposes fetch', () => {
  expect(typeof worker.fetch).toBe('function')
})
