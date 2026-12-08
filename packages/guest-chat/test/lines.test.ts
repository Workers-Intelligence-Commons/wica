// The small chat shows the visitor's messages, Wica's replies and its failures, and nothing of the
// work in between; Wica writes while the last item is the visitor's message.

import { expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { chatLines, writing } from '../src/index.ts'

const items = [
  { kind: 'message', id: 'm1', parts: [{ type: 'text', text: 'Hello' }] },
  { kind: 'reasoning', id: 'r1', text: 'thinking' },
  { kind: 'text', id: 't1', text: 'Hi there' },
  { kind: 'text', id: 't2', text: '  ' },
  { kind: 'message', id: 'm2', parts: [{ type: 'text', text: 'And?' }] },
  { kind: 'model_failed', id: 'f1', error: 'The model did not answer.' },
] as unknown as Item[]

test('the chat shows who said what, in order', () => {
  expect(chatLines(items)).toEqual([
    { key: 'm1', from: 'you', text: 'Hello' },
    { key: 't1', from: 'wica', text: 'Hi there' },
    { key: 'm2', from: 'you', text: 'And?' },
    { key: 'f1', from: 'failure', text: 'The model did not answer.' },
  ])
})

test('Wica writes until something follows the last message', () => {
  expect(writing(items.slice(0, 1))).toBe(true)
  expect(writing(items.slice(0, 3))).toBe(false)
  expect(writing(items)).toBe(false)
  expect(writing([])).toBe(false)
})
