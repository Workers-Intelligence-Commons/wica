import { expect, test } from 'bun:test'
import { composeHub } from '../src/hub.ts'

test('composes the hub without connecting to Postgres before the first request', () => {
  expect(typeof composeHub('postgres://wica@127.0.0.1:1/wica').fetch).toBe('function')
})
