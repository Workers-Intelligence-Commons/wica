import type { EmailSender } from '../../../email/port.ts'
import { fail, ok } from '../../../result.ts'
import type { ChannelTarget, NotificationChannel } from '../../port.ts'

type EmailTarget = Extract<ChannelTarget, { channel: 'email' }>

/** Notifications by email, through the sender the hub uses for its other emails (ADR 0021). */
export function emailChannel(options: {
  readonly sender: EmailSender
}): NotificationChannel<EmailTarget> {
  return {
    channel: 'email',
    async send(target, notification) {
      const sent = await options.sender.send({
        to: target.address,
        subject: notification.title,
        text: notification.text,
      })
      if (sent.ok) return ok(undefined)
      // An address that is not one can never be reached: the person should replace it.
      if (sent.failure._tag === 'InvalidRecipient')
        return fail({ _tag: 'TargetGone', channel: 'email' })
      return fail({ _tag: 'ChannelUnavailable', channel: 'email', cause: sent.failure.cause })
    },
  }
}
