import { describe, expect, test } from 'bun:test'
import { cloudflareSender, type SendEmailBinding } from './adapters/cloudflare/sender.ts'
import { smtpSender } from './adapters/smtp/sender.ts'
import type { EmailSender } from './port.ts'

/** An email as the provider received it, decoded as its recipient reads it. */
export type Delivered = {
  readonly from: string
  readonly to: string
  /** Every address the provider was asked to deliver to. */
  readonly recipients: readonly string[]
  readonly subject: string
  /** The text, with its line breaks as `\n`. */
  readonly text: string
}

/** A provider in place of the real one, which keeps what it receives. */
export type FakeProvider = {
  readonly delivered: readonly Delivered[]
  /** The provider refuses the next email. */
  refuseNext(): void
  close(): Promise<void>
}

/** An SMTP server in clear on `host` and `port`, for the SMTP adapter. */
export type FakeSmtpServer = FakeProvider & { readonly host: string; readonly port: number }

const FROM = 'Wica <wica@example.org>'

/** A `send_email` binding that keeps what the Worker hands it. */
function fakeBinding(): FakeProvider & { readonly binding: SendEmailBinding } {
  const delivered: Delivered[] = []
  let refuse = false
  return {
    delivered,
    refuseNext: () => {
      refuse = true
    },
    close: async () => undefined,
    binding: {
      async send(message) {
        if (refuse) {
          refuse = false
          throw new Error('E_SENDER_NOT_VERIFIED')
        }
        delivered.push({ ...message, recipients: [message.to] })
        return { messageId: String(delivered.length) }
      },
    },
  }
}

type Open = () => Promise<{ sender: EmailSender; provider: FakeProvider }>

/** Runs the behavior `EmailSender` promises against every adapter of the port. */
export function emailSenderConformance(fakes: { smtp: () => Promise<FakeSmtpServer> }): void {
  const adapters: Record<string, Open> = {
    smtp: async () => {
      const server = await fakes.smtp()
      const sender = smtpSender({
        host: server.host,
        port: server.port,
        security: 'none',
        from: FROM,
        timeoutMs: 2_000,
      })
      return { sender, provider: server }
    },
    cloudflare: async () => {
      const provider = fakeBinding()
      return { sender: cloudflareSender({ binding: provider.binding, from: FROM }), provider }
    },
  }

  for (const [name, open] of Object.entries(adapters)) {
    describe(`EmailSender on ${name}`, () => {
      test('delivers the email to its one recipient, from the operator’s address', async () => {
        const { sender, provider } = await open()
        const sent = await sender.send({
          to: 'ada@example.org',
          subject: 'Your sign-in link',
          text: 'Open https://wica.example.org/link?token=abc within five minutes.',
        })
        expect(sent).toEqual({ ok: true, value: undefined })
        expect(provider.delivered).toHaveLength(1)
        const [delivered] = provider.delivered
        expect(delivered?.recipients).toEqual(['ada@example.org'])
        expect(delivered?.to).toContain('ada@example.org')
        expect(delivered?.from).toContain('wica@example.org')
        expect(delivered?.subject).toBe('Your sign-in link')
        expect(delivered?.text.trimEnd()).toBe(
          'Open https://wica.example.org/link?token=abc within five minutes.',
        )
        await provider.close()
      })

      test('keeps every character and line of the text and subject', async () => {
        const { sender, provider } = await open()
        const text = [
          'Bonjour Ada,',
          '',
          '. a line that starts with a dot',
          '..and one with two',
          `a long line: ${'mot '.repeat(300)}`,
          'accents é à ü, symbols € ∑ and emoji 🌱',
          'tab\there, and the end.',
        ].join('\n')
        const subject = `Rappel : réunion à 14 h, ${'très '.repeat(20)}importante 🌱`
        expect(await sender.send({ to: 'ada@example.org', subject, text })).toEqual({
          ok: true,
          value: undefined,
        })
        expect(provider.delivered[0]?.subject).toBe(subject)
        expect(provider.delivered[0]?.text.trimEnd()).toBe(text)
        await provider.close()
      })

      test('sends a subject with line breaks on one line, adding no header or recipient', async () => {
        const { sender, provider } = await open()
        await sender.send({
          to: 'ada@example.org',
          subject: 'Hello\r\nBcc: eve@example.org\n\nInjected body',
          text: 'text',
        })
        const [delivered] = provider.delivered
        expect(delivered?.subject).toBe('Hello Bcc: eve@example.org Injected body')
        expect(delivered?.recipients).toEqual(['ada@example.org'])
        expect(delivered?.text.trimEnd()).toBe('text')
        await provider.close()
      })

      test('refuses a recipient that is not one address, sending nothing', async () => {
        const { sender, provider } = await open()
        for (const to of [
          '',
          'ada',
          'ada@example.org, eve@example.org',
          'ada@example.org\r\nBcc: eve@example.org',
          'Ada <ada@example.org>',
          'ada@example.org eve@example.org',
        ]) {
          expect(await sender.send({ to, subject: 's', text: 't' })).toEqual({
            ok: false,
            failure: { _tag: 'InvalidRecipient', to },
          })
        }
        expect(provider.delivered).toEqual([])
        await provider.close()
      })

      test('checks a provider that answers, sending nothing', async () => {
        const { sender, provider } = await open()
        expect(await sender.check()).toEqual({ ok: true, value: undefined })
        expect(provider.delivered).toEqual([])
        await provider.close()
      })

      test('answers EmailUnavailable when the provider refuses, and sends the next one', async () => {
        const { sender, provider } = await open()
        provider.refuseNext()
        const refused = await sender.send({ to: 'ada@example.org', subject: 'one', text: 't' })
        expect(refused.ok ? null : refused.failure._tag).toBe('EmailUnavailable')
        expect(provider.delivered).toEqual([])
        const next = await sender.send({ to: 'bob@example.org', subject: 'two', text: 't' })
        expect(next).toEqual({ ok: true, value: undefined })
        expect(provider.delivered.map((d) => d.subject)).toEqual(['two'])
        await provider.close()
      })
    })
  }
}
