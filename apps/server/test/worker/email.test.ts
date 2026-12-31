// The Worker's email: Cloudflare's email service once its binding is set, from the address an
// administrator gave, and no way to send any without the binding.

import { expect, test } from 'bun:test'
import { emailOf } from '../../src/worker/worker.ts'

test('sends through the binding, from the address of the setting', async () => {
  const handed: unknown[] = []
  const EMAIL = {
    send: async (message: unknown) => {
      handed.push(message)
      return { messageId: '1' }
    },
  }
  const sender = emailOf({ EMAIL })?.sender({ from: 'wica@example.org' })
  expect(
    await sender?.send({ to: 'ada@example.org', subject: 'Hello', text: 'Hello Ada' }),
  ).toEqual({ ok: true, value: undefined })
  expect(handed).toEqual([
    { from: 'wica@example.org', to: 'ada@example.org', subject: 'Hello', text: 'Hello Ada' },
  ])
})

test('offers no email without the binding', () => {
  expect(emailOf({})).toBeUndefined()
})
