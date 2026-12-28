// What the SMTP adapter adds to the port: encryption and signing in to the server. The fake server
// has a certificate for `localhost`, which the adapter trusts through its `ca` option.

import { expect, test } from 'bun:test'
import { smtpSender } from '../../src/email/adapters/smtp/sender.ts'
import { fakeSmtp, SMTP_CA } from './fake-smtp.ts'

const account = { user: 'wica', password: 'smtp-password' }
const email = { to: 'ada@example.org', subject: 'Hello', text: 'Hello Ada' }

test('upgrades to TLS before signing in, by default', async () => {
  const server = await fakeSmtp({ security: 'starttls', account })
  const sender = smtpSender({
    host: server.host,
    port: server.port,
    ...account,
    from: 'wica@example.org',
    ca: SMTP_CA,
    timeoutMs: 2_000,
  })
  expect(await sender.send(email)).toEqual({ ok: true, value: undefined })
  expect(server.delivered.map((d) => d.recipients)).toEqual([['ada@example.org']])
  expect(server.encrypted).toEqual([true])
  await server.close()
})

test('encrypts from the first byte with security tls', async () => {
  const server = await fakeSmtp({ security: 'tls', account })
  const sender = smtpSender({
    host: server.host,
    port: server.port,
    security: 'tls',
    ...account,
    from: 'wica@example.org',
    ca: SMTP_CA,
    timeoutMs: 2_000,
  })
  expect(await sender.send(email)).toEqual({ ok: true, value: undefined })
  expect(server.encrypted).toEqual([true])
  await server.close()
})

test('sends nothing in clear to a server that cannot upgrade to TLS', async () => {
  const server = await fakeSmtp({ security: 'none', account })
  const sender = smtpSender({
    host: server.host,
    port: server.port,
    ...account,
    from: 'wica@example.org',
    ca: SMTP_CA,
    timeoutMs: 2_000,
  })
  const sent = await sender.send(email)
  expect(sent.ok ? null : sent.failure._tag).toBe('EmailUnavailable')
  expect(server.delivered).toEqual([])
  await server.close()
})

test('refuses a server whose certificate it does not trust', async () => {
  const server = await fakeSmtp({ security: 'starttls', account })
  const sender = smtpSender({
    host: server.host,
    port: server.port,
    ...account,
    from: 'wica@example.org',
    timeoutMs: 2_000,
  })
  const sent = await sender.send(email)
  expect(sent.ok ? null : sent.failure._tag).toBe('EmailUnavailable')
  expect(server.delivered).toEqual([])
  await server.close()
})

test('answers EmailUnavailable to wrong credentials and to a server that does not answer', async () => {
  const server = await fakeSmtp({ security: 'starttls', account })
  const wrong = smtpSender({
    host: server.host,
    port: server.port,
    user: 'wica',
    password: 'wrong',
    from: 'wica@example.org',
    ca: SMTP_CA,
    timeoutMs: 2_000,
  })
  const refused = await wrong.send(email)
  expect(refused.ok ? null : refused.failure._tag).toBe('EmailUnavailable')
  expect(server.delivered).toEqual([])
  const port = server.port
  await server.close()

  const gone = smtpSender({ host: '127.0.0.1', port, from: 'wica@example.org', timeoutMs: 2_000 })
  const unreachable = await gone.send(email)
  expect(unreachable.ok ? null : unreachable.failure._tag).toBe('EmailUnavailable')
})

test('leaves no connection open behind an email, since a server takes only so many', async () => {
  const server = await fakeSmtp({ security: 'none' })
  const sending = () =>
    smtpSender({
      host: server.host,
      port: server.port,
      security: 'none',
      from: 'wica@example.org',
    }).send(email)
  for (let i = 0; i < 10; i++) expect(await sending()).toEqual({ ok: true, value: undefined })
  await Bun.sleep(50)
  expect(server.open()).toBe(0)
  await server.close()
})
