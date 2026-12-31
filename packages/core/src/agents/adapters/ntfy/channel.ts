import { fail, ok } from '../../../result.ts'
import type { ChannelTarget, NotificationChannel, Urgency } from '../../port.ts'

/** How long the server has to answer, since the person's next message waits for it. */
const ANSWER_MS = 10_000

type NtfyTarget = Extract<ChannelTarget, { channel: 'ntfy' }>

const PRIORITY: Record<Urgency, string> = { low: '2', normal: '3', high: '5' }

/**
 * Notifications through ntfy (https://ntfy.sh or a server of the person's own): a POST of the text
 * to the topic, with its title and priority as headers. `fetch` adds a token when the server asks
 * for one.
 */
export function ntfyChannel(
  options: { readonly fetch?: typeof fetch } = {},
): NotificationChannel<NtfyTarget> {
  const send = options.fetch ?? fetch
  return {
    channel: 'ntfy',
    async send(target, notification) {
      const url = `${target.server.replace(/\/+$/u, '')}/${encodeURIComponent(target.topic)}`
      try {
        const response = await send(url, {
          method: 'POST',
          signal: AbortSignal.timeout(ANSWER_MS),
          body: notification.text,
          headers: {
            // Header values are bytes; ntfy reads a title outside Latin-1 from the RFC 2047 form.
            Title: encodeHeader(notification.title),
            Priority: PRIORITY[notification.urgency],
          },
        })
        if (response.ok) return ok(undefined)
        if (response.status === 404 || response.status === 410) {
          return fail({ _tag: 'TargetGone', channel: 'ntfy' })
        }
        return fail({ _tag: 'ChannelUnavailable', channel: 'ntfy', cause: response.status })
      } catch (cause) {
        return fail({ _tag: 'ChannelUnavailable', channel: 'ntfy', cause })
      }
    },
  }
}

function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/u.test(value)) return value
  const bytes = new TextEncoder().encode(value)
  return `=?UTF-8?B?${btoa(String.fromCharCode(...bytes))}?=`
}
