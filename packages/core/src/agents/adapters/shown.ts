// What a notification shows on a device (ADR 0077), and the message that carries it there.

import { type Language, SOURCE_LANGUAGE } from '@workers-intelligence-commons/wica-client/api'
import type { Message } from '@workers-intelligence-commons/wica-client/notifications'
import { type Say, sayIn } from '../../texts/texts.ts'
import type { NamedNotification } from '../port.ts'

/** The identifiers one message carries at most: a push service takes about 4000 bytes. */
const MAX_WAITING = 100

/** Who needs the person and why, never what was said: the screen may be locked, or shared. */
function shownWords({ who, about }: NamedNotification, say: Say): { title: string; text: string } {
  const { name } = who
  switch (about.kind) {
    case 'news':
      return { title: say('notices', 'newsTitle', { name }), text: say('notices', 'shownNewsText') }
    case 'question':
      return {
        title: say('notices', 'shownQuestionTitle', { name }),
        text: say('notices', 'shownAnswerText'),
      }
    case 'permission':
    case 'check':
      return {
        title: say('notices', 'shownPermissionTitle', { name }),
        text: say('notices', 'shownAnswerText'),
      }
    case 'held':
      return {
        title: say('notices', 'shownHeldTitle', { name }),
        text: say('notices', 'shownHeldText'),
      }
    case 'stopped':
      return {
        title: say('notices', 'stoppedTitle', { name }),
        text: say('notices', 'shownStoppedText'),
      }
    case 'test':
      return { title: say('notices', 'testTitle'), text: say('notices', 'testText') }
  }
}

export const newMessage = (
  notification: NamedNotification,
  waiting: readonly string[],
  /** What the person reads (ADR 0098). */
  language: Language = SOURCE_LANGUAGE,
): Message => ({
  notification: {
    id: notification.id,
    from: { id: notification.who.id, name: notification.who.name },
    kind: notification.about.kind,
    path: notification.path,
    ...shownWords(notification, sayIn(language)),
  },
  ...waitingMessage(waiting),
})

/** What takes back everything but what still waits. */
export const waitingMessage = (waiting: readonly string[]): Message => ({
  waiting: waiting.slice(-MAX_WAITING),
})
