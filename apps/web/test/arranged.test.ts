// The sidebar lists the rooms as the person arranged them (ADR 0057): favorites first, then each
// folder by its name, then the others; hidden rooms apart, counted with those that wait.

import { expect, test } from 'bun:test'
import type { AgentRow, ChannelRow } from '@workers-intelligence-commons/wica-client'
import { arrangedList, foldersOf, hiddenWords, type Listed } from '../src/shell/arranged.ts'

const agent = (id: string, arranged: Partial<AgentRow> = {}): Listed => ({
  kind: 'agent',
  row: { id, name: id, ...arranged } as AgentRow,
})
const channel = (id: string, arranged: Partial<ChannelRow> = {}): Listed => ({
  kind: 'channel',
  row: { id, title: id, held: false, ...arranged } as ChannelRow,
})
const ids = (rooms: readonly Listed[]) => rooms.map(({ row }) => row.id)

test('puts favorites first, then folders by name, then the others, and hidden rooms apart', () => {
  const list = arrangedList(
    [
      agent('a'),
      agent('b', { favorite: true, folder: 'Home' }),
      channel('c', { folder: 'Work' }),
      agent('d', { folder: 'Home' }),
      agent('e', { hidden: true, favorite: true }),
      channel('f', { hidden: true, held: true }),
      agent('g', { hidden: true }),
    ],
    (id) => id === 'g',
  )
  expect(ids(list.favorites)).toEqual(['b'])
  expect(list.folders.map(([name, rooms]) => [name, ids(rooms)])).toEqual([
    ['Home', ['d']],
    ['Work', ['c']],
  ])
  expect(ids(list.rest)).toEqual(['a'])
  expect(ids(list.hidden)).toEqual(['e', 'f', 'g'])
  // A hidden channel held at its limit, and a hidden Wicamarade that asks, wait for the person.
  expect(list.hiddenWaiting).toBe(2)
})

test('counts a hidden channel whose Wicamarade asks the person as waiting', () => {
  const list = arrangedList(
    [channel('h', { hidden: true }), channel('i', { hidden: true })],
    (id) => id === 'h',
  )
  expect(list.hiddenWaiting).toBe(1)
})

test('counts the hidden rooms, and says how many wait only when some do', () => {
  expect(hiddenWords(3, 0)).toBe('3 hidden')
  expect(hiddenWords(3, 1)).toBe('3 hidden, 1 waits for you')
  expect(hiddenWords(3, 2)).toBe('3 hidden, 2 wait for you')
})

test('lists the folders of an organization by name, once each', () => {
  const rooms = [
    { folder: 'Work', organizationId: null },
    { folder: 'Home', organizationId: null },
    { folder: 'Work', organizationId: null },
    { folder: 'Bakery', organizationId: 'coop' },
    { folder: null, organizationId: null },
  ]
  expect(foldersOf(rooms, null)).toEqual(['Home', 'Work'])
  expect(foldersOf(rooms, 'coop')).toEqual(['Bakery'])
})
