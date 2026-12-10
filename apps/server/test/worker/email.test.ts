// The Worker's email: Cloudflare's email service once its binding and the sender's address are
// set, nothing without either, and a stopped start when only one of them is.

import { expect, test } from 'bun:test'
import { emailOf } from '../../src/worker/worker.ts'

const env = {
  DB: {},
  PEOPLE: {},
  WICA_MODEL_URL: 'https://serving.example.org/v1',
  WICA_MODEL: 'm',
}

test('sends through the binding, from the address of WICA_EMAIL_FROM', async () => {
  const handed: unknown[] = []
  const EMAIL = {
    send: async (message: unknown) => {
      handed.push(message)
      return { messageId: '1' }
    },
  }
  const sender = emailOf({ ...env, EMAIL, WICA_EMAIL_FROM: 'wica@example.org' } as never)
  expect(
    await sender?.send({ to: 'ada@example.org', subject: 'Hello', text: 'Hello Ada' }),
  ).toEqual({ ok: true, value: undefined })
  expect(handed).toEqual([
    { from: 'wica@example.org', to: 'ada@example.org', subject: 'Hello', text: 'Hello Ada' },
  ])
})

test('sends no email without the binding and the address, and stops on only one', () => {
  const EMAIL = { send: async () => ({ messageId: '1' }) }
  expect(emailOf(env as never)).toBeNull()
  expect(emailOf({ ...env, WICA_EMAIL_FROM: '' } as never)).toBeNull()
  expect(() => emailOf({ ...env, EMAIL } as never)).toThrow(
    'WICA_EMAIL_FROM must be set with the EMAIL binding',
  )
  expect(() => emailOf({ ...env, WICA_EMAIL_FROM: 'wica@example.org' } as never)).toThrow(
    'WICA_EMAIL_FROM is set, but the EMAIL binding is not',
  )
})
