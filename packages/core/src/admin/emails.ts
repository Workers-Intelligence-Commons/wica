// An address someone types for an account, as the services of the administration check it.

import { Refusal } from '../services/port.ts'

const EMAIL_MAX = 320
/** An address with one `@` between two parts without spaces, as forms check it. */
const EMAIL = /^[^\s@]+@[^\s@]+$/

/** The address without what surrounds it, or why it is none. */
export function emailOf(value: unknown): string | Refusal {
  const email = typeof value === 'string' ? value.trim() : ''
  return EMAIL.test(email) && email.length <= EMAIL_MAX
    ? email
    : new Refusal('InvalidRequest', 'Give an email address, such as ada@example.com.')
}
