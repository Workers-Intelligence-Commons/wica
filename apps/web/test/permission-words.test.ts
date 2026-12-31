// What a line of the permissions says (ADR 0084): the answer « as above » gives, where it comes
// from, and why what is answered here is not what happens.

import { describe, expect, test } from 'bun:test'
import type { PermissionView } from '@workers-intelligence-commons/wica-client/api'
import {
  aboveWords,
  actionsMet,
  actionWords,
  heldBackWords,
  linesOf,
} from '../src/settings/permission-words.ts'

const byDefault = { answer: 'ask', from: null } as const
const line = (view: Partial<PermissionView> = {}): PermissionView => ({
  on: {},
  name: null,
  answer: null,
  above: byDefault,
  holds: view.above ?? byDefault,
  ...view,
})

describe('« as above »', () => {
  test('says the answer it gives now and the level it comes from', () => {
    const from = (level: 'instance' | 'organization' | 'person' | 'agent', on = {}) =>
      line({ above: { answer: 'yolo', from: { level, name: 'Acme', on } } })
    expect(aboveWords(line(), 'agent')).toBe('As above: Ask, by default')
    expect(aboveWords(from('instance'), 'agent')).toBe('As above: YOLO, from this Wica')
    expect(aboveWords(from('organization'), 'agent')).toBe('As above: YOLO, from Acme')
    expect(aboveWords(from('person'), 'agent')).toBe('As above: YOLO, from all your Wicamarades')
    expect(aboveWords(from('agent'), 'agent')).toBe('As above: YOLO, from “Everything”')
    expect(aboveWords(from('person', { service: 'n' }), 'person')).toBe(
      'As above: YOLO, from the service',
    )
  })

  test('says what Wica does by itself where it depends on the call', () => {
    const everything = line({ above: { answer: null, from: null } })
    expect(aboveWords(everything, 'person')).toBe('As above: read freely, Ask before a change')
    expect(aboveWords(everything, 'instance')).toBe('By default: read freely, Ask before a change')
    const one = line({ on: { action: 'send' }, above: { answer: null, from: null } })
    expect(aboveWords(one, 'person')).toBe('As above: YOLO on its own things, Ask on yours')
  })
})

test('an answer that a level above narrows says what happens instead', () => {
  const instance = { answer: 'ask', from: { level: 'instance', on: {} } } as const
  expect(heldBackWords(line({ answer: 'yolo', holds: instance }), 'person')).toContain(
    'It stays on Ask, from this Wica',
  )
  const own = { answer: 'yolo', from: { level: 'person', on: {} } } as const
  expect(heldBackWords(line({ answer: 'yolo', holds: own }), 'person')).toBeNull()
})

test('the actions of a service are those answered and those its accounts were used for', () => {
  const notion = { name: 'notion', accounts: [{ label: 'notion' }, { label: 'work' }] } as never
  const used = ['notion__search', 'notion_work__write_page', 'mail__send', 'set_theme']
  expect(actionsMet(notion, used)).toEqual(['search', 'write_page'])
  const service = line({ on: { service: 'n' }, name: 'notion', answer: 'no' })
  const asked = line({ on: { service: 'n', action: 'search' }, name: 'notion', answer: 'ask' })
  const other = line({ on: { service: 'm', action: 'send' }, name: 'mail', answer: 'no' })
  const lines = linesOf(service, ['search', 'write_page'], [service, asked, other])
  expect(lines.map(({ on, answer }) => [on.action, answer])).toEqual([
    ['search', 'ask'],
    ['write_page', null],
  ])
})

test('an action reads in words, never by the name Wica knows it by', () => {
  expect(actionWords('send_to_conversation')).toBe('Sending a message')
  expect(actionWords('machines__run_command')).toBe('Run command')
})
