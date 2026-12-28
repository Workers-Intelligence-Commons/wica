// What the page shows that the journal does not hold: the messages not read yet, and where words
// were said; and how far a conversation scrolls to show what opened.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { scrollToShow } from '../src/conversation/in-sight.ts'
import { notReadYet } from '../src/conversation/kept.ts'
import { saidIn } from '../src/shell/said.ts'

const at = '2026-12-19T10:00:00.000Z'
const message = (id: string, text: string): Item => ({
  id,
  at,
  kind: 'message',
  parts: [{ type: 'text', text }],
})
/** The same, where Wica names who wrote it. */
const writtenBy = (personId: string, id: string, text: string): Item => ({
  id,
  at,
  kind: 'agent_message',
  agent: 'Mina',
  trust: 'known',
  parts: [{ type: 'text', text }],
  meta: { wake: { kind: 'person', someone: { personId, name: 'Mina' } } },
})
const reply = (id: string, text: string): Item => ({ id, at, kind: 'text', text })

describe('a message sent while the Wicamarade works', () => {
  const sent = { id: 's', text: 'And the tea?', after: 'm1' }

  test('waits until the conversation holds it', () => {
    expect(notReadYet([sent], [message('m1', 'Hello')], 'c')).toEqual([sent])
    expect(
      notReadYet([sent], [message('m1', 'Hello'), message('m2', 'And the tea?')], 'c'),
    ).toEqual([])
  })

  test('is not taken for the same words said before, nor for its twin', () => {
    const before = [message('m0', 'And the tea?'), message('m1', 'Hello')]
    expect(notReadYet([sent], before, 'c')).toEqual([sent])
    const twin = { ...sent, id: 't' }
    expect(notReadYet([sent, twin], [...before, message('m2', 'And the tea?')], 'c')).toEqual([
      twin,
    ])
  })

  test('is found where Wica names who wrote it, as in the room of someone else', () => {
    expect(
      notReadYet(
        [{ ...sent, after: null }],
        [writtenBy('mina', 'm2', 'And the tea?')],
        'c',
        'mina',
      ),
    ).toEqual([])
    // Someone else who says the same has not sent it for them.
    expect(
      notReadYet([{ ...sent, after: null }], [writtenBy('leo', 'm2', 'And the tea?')], 'c', 'mina'),
    ).toEqual([{ ...sent, after: null }])
  })

  test('goes with the conversation it followed once that one is rewritten', () => {
    expect(notReadYet([sent], [message('other', 'Hello')], 'c')).toEqual([])
  })
})

describe('a message sent before the person edited an earlier one', () => {
  const first = { id: 's', text: 'Put my receipts in order', after: null, branch: 'c' }

  test('is not waiting in the new version, which never held those words', () => {
    const items = [message('n1', 'Say hello'), reply('r1', 'Hello!')]
    expect(notReadYet([first], items, 'c~1')).toEqual([])
  })

  test('still waits in the version it was sent in', () => {
    expect(notReadYet([first], [], 'c')).toEqual([first])
  })

  test('is also dropped when the edited message was not the first', () => {
    const second = { id: 's2', text: 'Tea next', after: 'r1', branch: 'c' }
    const items = [message('m1', 'Hello'), reply('r1', 'Hi'), message('n2', 'Coffee instead')]
    expect(notReadYet([second], items, 'c~1')).toEqual([])
  })
})

describe('words said in a room', () => {
  const items = [
    message('m1', 'The receipt for the shed is in the drawer.'),
    reply('r1', 'I wrote it down.'),
    message('m2', 'My Résumé too, with the RECEIPT.'),
  ]

  test('are found in the newest message that holds them all, whatever the case and accents', () => {
    expect(saidIn(items, 'receipt')?.word).toBe('RECEIPT')
    expect(saidIn(items, 'resume')?.word).toBe('Résumé')
    expect(saidIn(items, 'shed receipt')).toEqual({
      before: 'The receipt for the ',
      word: 'shed',
      after: ' is in the drawer.',
    })
  })

  test('are not found when a word is missing, or when nothing is looked for', () => {
    expect(saidIn(items, 'receipt greenhouse')).toBeNull()
    expect(saidIn(items, '  ')).toBeNull()
  })
})

describe('what opens in a conversation', () => {
  const view = { top: 100, bottom: 500 }

  test('moves nothing when it is in view, and comes whole into view otherwise', () => {
    expect(scrollToShow({ top: 150, bottom: 300 }, view)).toBe(0)
    const low = scrollToShow({ top: 450, bottom: 600 }, view)
    expect(600 - low).toBeLessThanOrEqual(view.bottom)
    const high = scrollToShow({ top: 20, bottom: 200 }, view)
    expect(20 - high).toBeGreaterThanOrEqual(view.top)
  })

  test('shows its beginning when it is taller than the view', () => {
    const by = scrollToShow({ top: 300, bottom: 1200 }, view)
    expect(300 - by).toBeGreaterThanOrEqual(view.top)
    expect(300 - by).toBeLessThan(view.top + 40)
  })
})
