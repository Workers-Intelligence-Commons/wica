// What a notification shows on a device (ADR 0077), and the message that carries it there.

import type { Message } from '@workers-intelligence-commons/wica-client/notifications'
import type { NamedNotification } from '../port.ts'

/** The identifiers one message carries at most: a push service takes about 4000 bytes. */
const MAX_WAITING = 100

/** Who needs the person and why, never what was said: the screen may be locked, or shared. */
function shownWords({ who, about }: NamedNotification): { title: string; text: string } {
  switch (about.kind) {
    case 'news':
      return { title: `${who.name} tells you something`, text: 'Press to read it.' }
    case 'question':
      return { title: `${who.name} asks you something`, text: 'Press to answer.' }
    case 'permission':
    case 'check':
      return { title: `${who.name} asks for your permission`, text: 'Press to answer.' }
    case 'held':
      return { title: `Your Wicamarades wait in ${who.name}`, text: 'Press to let them go on.' }
    case 'stopped':
      return { title: `${who.name} stopped`, text: 'Press to see why.' }
    case 'test':
      return { title: 'Notifications work here', text: 'You asked Wica for this test.' }
  }
}

export const newMessage = (
  notification: NamedNotification,
  waiting: readonly string[],
): Message => ({
  notification: {
    id: notification.id,
    from: { id: notification.who.id, name: notification.who.name },
    kind: notification.about.kind,
    path: notification.path,
    ...shownWords(notification),
  },
  ...waitingMessage(waiting),
})

/** What takes back everything but what still waits. */
export const waitingMessage = (waiting: readonly string[]): Message => ({
  waiting: waiting.slice(-MAX_WAITING),
})
