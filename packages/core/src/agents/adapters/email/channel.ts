import { SOURCE_LANGUAGE } from '@workers-intelligence-commons/wica-client/api'
import type { EmailSender } from '../../../email/port.ts'
import { fail, ok } from '../../../result.ts'
import { sayIn } from '../../../texts/texts.ts'
import type { ChannelTarget, NotificationChannel } from '../../port.ts'

type EmailTarget = Extract<ChannelTarget, { channel: 'email' }>

/** Notifications by email, through the sender Wica uses for its other emails (ADR 0021). */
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
    // Anyone could name any address: Wica writes to it only once its owner opened this link.
    async confirm(target, link, language) {
      const say = sayIn(language ?? SOURCE_LANGUAGE)
      const sent = await options.sender.send({
        to: target.address,
        subject: say('emails', 'noticesSubject'),
        text: say('emails', 'noticesText', { link }),
      })
      if (sent.ok) return ok(undefined)
      if (sent.failure._tag === 'InvalidRecipient')
        return fail({ _tag: 'TargetGone', channel: 'email' })
      return fail({ _tag: 'ChannelUnavailable', channel: 'email', cause: sent.failure.cause })
    },
  }
}
