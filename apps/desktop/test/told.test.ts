// What the application takes from a Wica that says anything (ADR 0094).

import { describe, expect, test } from 'bun:test'
import { messageIn } from '../src/main/told.ts'

const sent = {
  id: 'n1',
  from: { id: 'rosa', name: 'Rosa' },
  kind: 'news',
  title: 'Rosa tells you something',
  text: 'Press to read it.',
  path: '/ada/rosa?at=1',
}

describe('a message of notifications', () => {
  test('is taken as Wica sends it, and without what it does not name', () => {
    expect(messageIn({ notification: sent, waiting: ['n1'] })).toEqual({
      notification: sent as never,
      waiting: ['n1'],
    })
    expect(messageIn({ waiting: [] })).toEqual({ waiting: [] })
    expect(
      messageIn({ notification: { ...sent, icon: 'file:///etc/passwd' }, waiting: [] }),
    ).toEqual({ notification: sent as never, waiting: [] })
  })

  test('is refused when a press would lead elsewhere, or its words are none', () => {
    const wrong = [
      { path: 'https://evil.example' },
      { path: '@evil.example/' },
      { title: 'a'.repeat(5000) },
      { title: '' },
      { text: { toString: 'x' } },
      { from: null },
      { from: { id: 1, name: 'Rosa' } },
    ]
    for (const it of wrong)
      expect(messageIn({ notification: { ...sent, ...it }, waiting: [] })).toBeNull()
    for (const it of [null, 'text', [], {}, { waiting: 'all' }]) expect(messageIn(it)).toBeNull()
  })
})
