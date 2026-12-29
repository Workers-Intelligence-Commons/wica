// The notifications of Wica on this computer (ADR 0094): one for each Wicamarade, as in a browser
// (ADR 0077), taken back once the person saw elsewhere what they are about. What Wica sends is
// checked here, since it may be a Wica of anyone.

import {
  type Change,
  changesFor,
  type Gathered,
  type Sent,
  wordsOf,
} from '@workers-intelligence-commons/wica-client/notifications'
import { readJson, writeJson } from '@workers-intelligence-commons/wica-machine/programs'
import { Notification } from 'electron'
import { say } from '../language.ts'
import { isText, messageIn, REMEMBERED } from './told.ts'

/** The words of a notification: Wica wrote those of one thing, and the application gathers several. */
const inWords = (held: Gathered): ReturnType<typeof wordsOf> =>
  held.items.length === 1
    ? wordsOf(held)
    : {
        title: say('desktop', 'gatheredTitle', {
          name: held.items.at(-1)?.from.name ?? '',
          things: held.items.length,
        }),
        body: say('desktop', 'gatheredText'),
      }

export type Notifications = {
  /** Shows or takes back what Wica sent. */
  readonly take: (value: unknown) => void
  /** What still waits, asked for once this computer is connected again. */
  readonly caughtUp: (waiting: readonly string[]) => void
  /** Takes everything back, such as when the person chooses another Wica. */
  readonly clear: () => void
}

export async function notifications(options: {
  readonly icon: string
  /** The file of those already shown. */
  readonly told: string
  /** Whether the person is in front of Wica, which shows them what waits by itself. */
  readonly inFront: () => boolean
  readonly open: (path: string) => void
}): Promise<Notifications> {
  const showing = new Map<string, { readonly held: Gathered; readonly it: Notification }>()
  const read = await readJson(options.told)
  let told: readonly string[] =
    read.ok && Array.isArray(read.value) ? read.value.filter(isText) : []
  let writing: Promise<unknown> = Promise.resolve()
  function remember(ids: readonly string[]) {
    const fresh = ids.filter((id) => !told.includes(id))
    if (fresh.length === 0) return
    told = [...told, ...fresh].slice(-REMEMBERED)
    const kept = told
    writing = writing.then(() => writeJson(options.told, kept))
  }

  function close(from: string) {
    showing.get(from)?.it.close()
    showing.delete(from)
  }
  function show(held: Gathered, loud: boolean) {
    close(held.from)
    if (!Notification.isSupported()) return
    const { title, body } = inWords(held)
    const it = new Notification({
      title,
      // Some desktops read marks in these words, such as links and images.
      body: body.replaceAll(/[<>&]/gu, ''),
      icon: options.icon,
      silent: !loud,
    })
    it.on('click', () => {
      close(held.from)
      options.open(held.items.at(-1)?.path ?? '/')
    })
    showing.set(held.from, { held, it })
    it.show()
  }
  const apply = (changes: readonly Change[]) => {
    for (const change of changes)
      if ('close' in change) close(change.close)
      else show(change.show, change.loud)
  }
  const held = () => [...showing.values()].map((it) => it.held)

  return {
    take(value) {
      const message = messageIn(value)
      if (message === null) return
      const { notification, waiting } = message
      if (notification !== undefined) remember([notification.id])
      const quiet = notification !== undefined && notification.kind !== 'test' && options.inFront()
      apply(changesFor(held(), quiet ? { waiting } : message))
    },
    caughtUp(waiting) {
      apply(changesFor(held(), { waiting }))
      const missed = waiting.filter((id) => !told.includes(id))
      remember(missed)
      if (missed.length === 0 || options.inFront()) return
      const from = { id: 'missed', name: 'Wica' }
      const words = { title: say('desktop', 'missedTitle'), text: say('desktop', 'missedText') }
      const items = missed.map((id): Sent => ({ id, from, kind: 'news', path: '/', ...words }))
      show({ from: from.id, items }, true)
    },
    clear: () => [...showing.keys()].forEach(close),
  }
}
