// Who else is in a room, as its row, its door and its wall show them (ADR 0085).

import { describe, expect, test } from 'bun:test'
import type {
  AroundView,
  PersonView,
  SharedRoomView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  answeringWords,
  keyOfMate,
  livelyFirst,
  matesIn,
  matesWords,
  shownOf,
} from '../src/people/mates.ts'
import { peopleIn } from '../src/people/people.ts'

const person = (id: string, here = false): PersonView => ({
  id,
  name: `${id[0]!.toUpperCase()}${id.slice(1)} Petit`,
  username: id,
  ...(here ? { here } : {}),
})
const around = (blocked: readonly string[] = []): AroundView => ({
  me: person('ada'),
  people: ['sam', 'mina', 'leo', 'ines', 'joel'].map((id) => person(id, id === 'joel')),
  agents: [{ id: 'week', name: 'Week', owner: 'sam' }],
  rooms: [],
  contacts: [],
  asked: [],
  asks: [],
  blocked,
})
const room: SharedRoomView = {
  id: 'trip',
  kind: 'channel',
  owner: 'sam',
  level: 'use',
  people: ['sam', 'mina', 'leo', 'ines', 'joel'],
  gave: [],
  guests: 0,
  link: false,
  agents: ['mine', 'week'],
  working: ['week'],
}
const own = new Map([['mine', 'Garden']])
const keys = (mates: ReturnType<typeof matesIn>) => mates.map(keyOfMate)

describe('who else is in a room', () => {
  const mates = matesIn(room, room.agents, peopleIn(around()), own)

  test('keep their place where they are pressed, and those at work come forward in a list', () => {
    expect(keys(mates)).toEqual(['sam', 'mina', 'leo', 'ines', 'joel', 'mine', 'week'])
    // Whose room it is stays first, away as they are.
    expect(keys(livelyFirst(mates)).slice(0, 3)).toEqual(['sam', 'joel', 'week'])
  })

  test('are four at most and then a count, which never says « +1 »', () => {
    expect(shownOf(mates)).toHaveLength(4)
    expect(shownOf(mates.slice(0, 5))).toHaveLength(5)
    expect(shownOf(mates, 2)).toHaveLength(2)
  })

  test('are all named to someone who does not see them, with whose Wicamarade each is', () => {
    expect(matesWords(mates)).toBe(
      'With Sam, Mina, Leo, Ines, Joel (here), Garden, Week of @sam (at work)',
    )
    expect(answeringWords(mates)).toBe('Week of @sam is answering')
  })

  test('leave out whoever the person blocked, and say when a link opens it', () => {
    const open = { ...room, link: true, guests: 2 }
    const left = matesIn(open, [], peopleIn(around(['mina'])), own)
    expect(keys(left)).toEqual(['sam', 'leo', 'ines', 'joel', 'link'])
    expect(matesWords(left)).toContain('2 people with the link')
  })
})
