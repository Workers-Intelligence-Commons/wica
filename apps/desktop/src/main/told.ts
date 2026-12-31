// What a Wica says of its notifications (ADR 0094), checked before anything of it shows: it may be the
// Wica of anyone.

import type { Message, Sent } from '@workers-intelligence-commons/wica-client/notifications'
import { isRecord } from '@workers-intelligence-commons/wica-machine/programs'

/** How many notifications this computer remembers to have shown. */
export const REMEMBERED = 500
const LONGEST = 300

export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= LONGEST

function sentIn(value: unknown): Sent | null {
  if (!isRecord(value) || !isRecord(value['from'])) return null
  const { id, title, text, path, kind } = value
  const { id: agent, name } = value['from']
  if (![id, title, text, path, kind, agent, name].every(isText)) return null
  // A place in Wica, never the address of another site, which two slashes begin.
  if (!/^\/(?![/\\])/u.test(path as string)) return null
  return { id, title, text, path, kind, from: { id: agent, name } } as Sent
}

/** What Wica sent, or `null` when it is not a message of notifications. */
export function messageIn(value: unknown): Message | null {
  if (!isRecord(value) || !Array.isArray(value['waiting'])) return null
  const waiting = value['waiting'].filter(isText).slice(0, REMEMBERED)
  if (value['notification'] === undefined) return { waiting }
  const notification = sentIn(value['notification'])
  return notification === null ? null : { waiting, notification }
}
