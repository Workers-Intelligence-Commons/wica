// What the browser shows of the notifications (ADR 0077): one for each Wicamarade, and nothing the
// person saw since. The worker that shows them runs in notifications.browser.ts.

import { describe, expect, test } from 'bun:test'
import { browserName } from '../src/notifications/device.ts'
import {
  type Change,
  changesFor,
  type Gathered,
  type Message,
  type Sent,
  wordsOf,
} from '@workers-intelligence-commons/wica-client/notifications'

const sent = (id: string, name: string): Sent => ({
  id,
  from: { id: name, name },
  kind: 'news',
  title: `${name} tells you something`,
  text: 'Press to read it.',
  path: `/ada/${name}?at=${id}`,
})

/** A screen that shows what the changes ask, each message after the other. */
function screen(...messages: readonly Message[]): readonly Gathered[] {
  let shown: readonly Gathered[] = []
  const apply = (change: Change) => {
    const from = 'close' in change ? change.close : change.show.from
    const others = shown.filter((it) => it.from !== from)
    shown = 'close' in change ? others : [...others, change.show]
  }
  for (const message of messages) changesFor(shown, message).forEach(apply)
  return shown
}
const titles = (shown: readonly Gathered[]) => shown.map((it) => wordsOf(it).title)

describe('the notifications a browser shows', () => {
  const garden = { notification: sent('1', 'Garden'), waiting: ['1'] }
  const again = { notification: sent('2', 'Garden'), waiting: ['1', '2'] }
  const taxes = { notification: sent('3', 'Taxes'), waiting: ['1', '2', '3'] }

  test('gather by Wicamarade, and a press leads to the newest', () => {
    const shown = screen(garden, again, taxes)
    expect(titles(shown)).toEqual(['Garden has 2 things for you', 'Taxes tells you something'])
    expect(shown[0]?.items.at(-1)?.path).toBe('/ada/Garden?at=2')
    // The same message delivered twice counts once.
    expect(titles(screen(garden, garden))).toEqual(['Garden tells you something'])
  })

  test('leave once what they are about was seen, whether something new came or not', () => {
    expect(titles(screen(garden, again, taxes, { waiting: ['2'] }))).toEqual([
      'Garden tells you something',
    ])
    expect(screen(garden, again, { waiting: [] })).toEqual([])
    expect(titles(screen(garden, { ...taxes, waiting: ['3'] }))).toEqual([
      'Taxes tells you something',
    ])
  })

  test('stay when they came after the page asked what still waits', () => {
    // The page asked while Garden's first alone was there, so its answer says nothing of the others.
    const late = { waiting: ['1'], of: ['1'] }
    expect(titles(screen(garden, again, taxes, late))).toEqual([
      'Garden has 2 things for you',
      'Taxes tells you something',
    ])
    expect(titles(screen(garden, again, taxes, { waiting: [], of: ['1'] }))).toEqual([
      'Taxes tells you something',
      'Garden tells you something',
    ])
  })

  test('make a sound only for what is new', () => {
    const changes = changesFor(screen(garden, again), { ...taxes, waiting: ['2', '3'] })
    expect(changes.map((it) => ('show' in it ? [it.show.from, it.loud] : it.close))).toEqual([
      ['Garden', false],
      ['Taxes', true],
    ])
  })
})

test('a device is named as its person would say it', () => {
  const named = {
    'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0': 'Firefox on Android',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36':
      'Chrome on Linux',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0':
      'Edge on Windows',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15':
      'Safari on Mac',
    'something else': 'A browser',
  }
  for (const [agent, name] of Object.entries(named)) expect(browserName(agent)).toBe(name)
})
