import { fail, ok } from '../../../result.ts'
import type { ChannelTarget, NotificationChannel } from '../../port.ts'

type EmailTarget = Extract<ChannelTarget, { channel: 'email' }>

export type EmailMessage = { readonly to: string; readonly subject: string; readonly text: string }

/** Notifications by email, through the sender the hub uses for its other emails. */
export function emailChannel(options: {
  readonly sendEmail: (message: EmailMessage) => Promise<void>
}): NotificationChannel<EmailTarget> {
  return {
    channel: 'email',
    async send(target, notification) {
      try {
        await options.sendEmail({
          to: target.address,
          subject: notification.title,
          text: notification.text,
        })
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'ChannelUnavailable', channel: 'email', cause })
      }
    },
  }
}
