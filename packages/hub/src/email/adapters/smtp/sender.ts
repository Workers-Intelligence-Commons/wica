import { SMTPClient } from 'emailjs'
import { fail, ok } from '../../../result.ts'
import { type EmailSender, isOneAddress, oneLine } from '../../port.ts'

// Emails through an SMTP server, which covers most providers and a server of one's own, through
// emailjs. It needs TCP sockets, so it runs on Compose and locally, not on Cloudflare.

export type SmtpOptions = {
  readonly host: string
  /** Absent: 587 with STARTTLS, 465 with TLS, 25 without encryption. */
  readonly port?: number
  /**
   * `starttls` (the default) upgrades the connection before anything else is sent and fails if
   * the server cannot; `tls` encrypts from the first byte; `none` sends in clear, for a relay on
   * a trusted network only.
   */
  readonly security?: 'starttls' | 'tls' | 'none'
  /** The account the hub signs in to the server with; absent, it sends without signing in. */
  readonly user?: string
  readonly password?: string
  /** The sender's address, such as `Wica <hub@example.org>`. */
  readonly from: string
  /** A certificate authority to trust besides the system's, in PEM, such as a private server's. */
  readonly ca?: string
  /** How long to wait for each answer of the server, in milliseconds: 10 seconds by default. */
  readonly timeoutMs?: number
}

export function smtpSender(options: SmtpOptions): EmailSender {
  const security = options.security ?? 'starttls'
  const socket = options.ca === undefined ? true : { ca: options.ca }
  const client = new SMTPClient({
    host: options.host,
    ...(options.port === undefined ? {} : { port: options.port }),
    ssl: security === 'tls' ? socket : false,
    tls: security === 'starttls' ? socket : false,
    ...(options.user === undefined ? {} : { user: options.user }),
    ...(options.password === undefined ? {} : { password: options.password }),
    timeout: options.timeoutMs ?? 10_000,
  })
  return {
    async send(email) {
      if (!isOneAddress(email.to)) return fail({ _tag: 'InvalidRecipient', to: email.to })
      try {
        await client.sendAsync({
          from: options.from,
          to: email.to,
          subject: oneLine(email.subject),
          text: email.text,
        })
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'EmailUnavailable', cause })
      }
    },
  }
}
