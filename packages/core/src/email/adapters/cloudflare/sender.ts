import { fail, ok } from '../../../result.ts'
import { type EmailSender, isOneAddress, oneLine } from '../../port.ts'

// Emails through Cloudflare's email service, from a Worker's `send_email` binding.

/** The part of a Worker's `send_email` binding Wica uses. */
export type SendEmailBinding = {
  send(message: {
    readonly from: string
    readonly to: string
    readonly subject: string
    readonly text: string
  }): Promise<unknown>
}

export type CloudflareEmailOptions = {
  readonly binding: SendEmailBinding
  /** The sender's address, on a domain the Cloudflare account sends from. */
  readonly from: string
}

export function cloudflareSender(options: CloudflareEmailOptions): EmailSender {
  return {
    // The binding offers nothing but sending.
    check: async () => ok(undefined),
    async send(email) {
      if (!isOneAddress(email.to)) return fail({ _tag: 'InvalidRecipient', to: email.to })
      try {
        await options.binding.send({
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
