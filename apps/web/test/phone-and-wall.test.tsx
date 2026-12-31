// A room's wall, with its search and the tools dropped on it, and Wica on a phone: a room alone on
// the screen, the hall as the list of rooms. React Native for Web stands in for React Native, as
// Expo's web export does.

import { describe, expect, test } from 'bun:test'
import { ICONS } from '@workers-intelligence-commons/icons'
import { createWicaClient, type WicaClient } from '@workers-intelligence-commons/wica-client'
import type { RoomState } from '../src/rooms/watch.tsx'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { Room } = await import('../src/rooms/Room.tsx')
const { fullScreen, isRoom, Shell } = await import('../src/screens/Shell.tsx')
const { waitingElsewhere, withSeatsWaiting } = await import('../src/rooms/watch.tsx')
const { rowLine, WicamaradeRow } = await import('../src/shell/RoomList.tsx')
const { Text } = await import('react-native')
const { WicaProvider } = await import('@workers-intelligence-commons/wica-react')

/** A client whose requests never answer: the frame draws without Wica. */
const unanswered = createWicaClient({ url: 'http://wica.test', fetch: () => new Promise(() => {}) })

/** Nothing reads the client while the page is drawn on the server, so an empty one does. */
const html = (page: ReactNode) =>
  renderToStaticMarkup(<WicaProvider client={{} as WicaClient}>{page}</WicaProvider>)

const views = [
  {
    id: 'did',
    icon: 'list-checks',
    label: 'What Papers did',
    word: 'Activity',
    render: () => 'steps',
  },
] as const

describe("a room's wall", () => {
  test('has the search of the room, which opens on demand', () => {
    const out = html(
      <Room title="Papers" crab="agt_3c6ef362" views={views}>
        <Text>the talk</Text>
      </Room>,
    )
    expect(out).toContain('aria-label="Find in this conversation (Ctrl+F)"')
    expect(out).toContain('data-find=""')
    expect(out).toContain(`<path d="${ICONS['magnifying-glass']}">`)
    expect(out).not.toContain('role="search"')
  })

  test("takes a tool dropped on it, for the room's Wicamarade", () => {
    const out = html(
      <Room
        title="Papers"
        crab="agt_3c6ef362"
        views={views}
        receiver={{ id: 'a1', name: 'Papers' }}
      >
        <Text>the talk</Text>
      </Room>,
    )
    const wall = /<[^>]*role="banner"[^>]*>/u.exec(out)?.[0] ?? ''
    expect(wall).toContain('data-gift-to="a1"')
    expect(wall).toContain('data-gift-name="Papers"')
  })

  test('has no search before its conversation exists, and takes no tool without a Wicamarade', () => {
    const out = html(
      <Room title="New quick question" crab={null} views={[]} find={false}>
        <Text>the talk</Text>
      </Room>,
    )
    expect(out).not.toContain('Find in this conversation')
    expect(out).not.toContain('data-gift-to')
  })

  test('shows what it is given under the wall and over the conversation, such as the tray of tools', () => {
    const out = html(
      <Room title="Papers" crab="agt_3c6ef362" views={views} under={<Text>the tray</Text>}>
        <Text>the talk</Text>
      </Room>,
    )
    expect(out.indexOf('the tray')).toBeGreaterThan(out.indexOf('role="banner"'))
    expect(out.indexOf('the tray')).toBeLessThan(out.indexOf('the talk'))
  })
})

describe("a room's name and way back", () => {
  test('leads back where it is told, such as to all the settings', () => {
    const out = html(
      <Room
        title="What should I plant in December in a small garden?"
        crab={null}
        views={[]}
        find={false}
        back={{
          to: { page: 'settings', place: { group: 'you', section: 'profile' }, menu: true },
          label: 'Back to all settings',
          word: 'Settings',
        }}
      >
        <Text>the talk</Text>
      </Room>,
    )
    expect(out).toContain('aria-label="Back to all settings"')
    expect(out).not.toContain('aria-label="Back to Home"')
  })
})

describe('the toast slot', () => {
  test("is the wall's alone in a room, the trash included, so a toast never shows twice", () => {
    expect(isRoom({ page: 'trash' })).toBe(true)
    expect(isRoom({ page: 'home' })).toBe(true)
    expect(isRoom({ page: 'not-found' })).toBe(false)
  })
})

/** The state of a Wicamarade's seat in `channel`, which asks the person something. */
const seat = (channel: string) => ({
  presence: 'waiting' as const,
  doing: null,
  unread: 0,
  requests: [{}] as never,
  lastReply: null,
  news: [],
  failure: null,
  tools: [],
  crab: 'waiting' as const,
  seat: { channel, agent: 'cook' },
})

describe('Wica on a phone', () => {
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const page = (route: Parameters<typeof fullScreen>[0]) =>
    html(
      <WicaProvider client={unanswered}>
        <Shell route={route} rail={<Text>the rail</Text>} sidebar={<Text>the rooms</Text>}>
          <Text>the place</Text>
        </Shell>
      </WicaProvider>,
    )

  test('gives a room the whole screen, without the rail', () => {
    expect(fullScreen({ page: 'agent', agentId: 'a' }, 'phone')).toBe(true)
    expect(fullScreen({ page: 'conversation', conversationId: 'c' }, 'phone')).toBe(true)
    expect(fullScreen({ page: 'agent', agentId: 'a' }, 'tablet')).toBe(false)
    expect(fullScreen({ page: 'home' }, 'phone')).toBe(false)
    expect(
      fullScreen({ page: 'settings', place: { group: 'you', section: 'profile' } }, 'phone'),
    ).toBe(false)
  })

  // A page drawn outside a browser has no width, so it is drawn as on a phone.
  test('draws a room alone, and the hall under the top bar with no list over it', () => {
    const room = page({ page: 'agent', agentId: 'a' })
    expect(room).not.toContain('the rail')
    expect(room).toContain('wica-app-full')
    const hall = page({ page: 'home' })
    expect(hall).toContain('the rail')
    expect(hall).not.toContain('the rooms')
    expect(hall).not.toContain('>Menu<')
  })

  test('counts on the way back to the hall what waits in the other rooms only', () => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const state = (requests: number, unread: number) => ({
      presence: 'idle' as const,
      doing: null,
      unread,
      requests: Array.from({ length: requests }, () => ({}) as never),
      lastReply: null,
      news: [],
      failure: null,
      tools: [],
      crab: 'rest' as const,
    })
    const states = new Map([
      ['here', state(1, 0)],
      ['there', state(2, 3)],
      ['calm', state(0, 0)],
    ])
    // Requests wait for the person; replies not read yet do not.
    expect(waitingElsewhere(states, 'here')).toBe(2)
    expect(waitingElsewhere(states, null)).toBe(3)
  })

  test('counts a channel that waits to go on, and a Wicamarade that asks in a channel, except in that channel', () => {
    const states = new Map([['kitchen:cook', seat('kitchen')]])
    expect(waitingElsewhere(states, null)).toBe(1)
    expect(waitingElsewhere(states, 'kitchen')).toBe(0)
    expect(waitingElsewhere(states, 'cook')).toBe(1)
    expect(waitingElsewhere(new Map(), null, ['chat'])).toBe(1)
    expect(waitingElsewhere(new Map(), 'chat', ['chat'])).toBe(0)
  })

  test('makes a Wicamarade that works in a channel work in its own row, which says what it does', () => {
    const { seat: _seat, ...base } = seat('kitchen')
    const idle = {
      ...base,
      presence: 'idle' as const,
      crab: 'rest' as const,
      requests: [] as never,
    }
    const there = {
      ...seat('kitchen'),
      presence: 'working' as const,
      crab: 'working' as const,
      doing: 'Searching Notion for “box 7”…',
      requests: [] as never,
    }
    const seen = withSeatsWaiting(
      new Map<string, RoomState>([
        ['cook', idle],
        ['kitchen:cook', there],
      ]),
    )
    expect(seen.get('cook')).toMatchObject({
      presence: 'working',
      doing: 'Searching Notion for “box 7”…',
    })
    expect(rowLine(seen.get('cook'), 'working', false)).toBe('Searching Notion for “box 7”…')
    // What it does in its own room comes first.
    const busy = { ...idle, presence: 'working' as const, doing: 'Reading its notes…' }
    expect(
      withSeatsWaiting(
        new Map<string, RoomState>([
          ['cook', busy],
          ['kitchen:cook', there],
        ]),
      ).get('cook')?.doing,
    ).toBe('Reading its notes…')
  })

  test('makes a Wicamarade that asks in a channel wait in its own row, which leads to that channel', () => {
    const { seat: _seat, ...asking } = seat('kitchen')
    const own = {
      ...asking,
      presence: 'idle' as const,
      crab: 'rest' as const,
      requests: [] as never,
    }
    const kitchen = [{ id: 'kitchen', title: 'Kitchen garden' }]
    const seen = withSeatsWaiting(
      new Map<string, RoomState>([
        ['cook', own],
        ['kitchen:cook', seat('kitchen')],
      ]),
      kitchen,
    )
    expect(seen.get('cook')).toMatchObject({
      presence: 'waiting',
      asksIn: { channel: 'kitchen', title: 'Kitchen garden' },
    })
    // What it asks in its own room needs no channel to answer in.
    const inItsRoom = { ...own, presence: 'waiting' as const, crab: 'waiting' as const }
    expect(
      withSeatsWaiting(
        new Map<string, RoomState>([
          ['cook', inItsRoom],
          ['kitchen:cook', seat('kitchen')],
        ]),
        kitchen,
      ).get('cook')?.asksIn,
    ).toBeUndefined()
  })
})

describe('a row of the list of rooms', () => {
  const state = {
    presence: 'idle' as const,
    doing: null,
    unread: 0,
    requests: [],
    lastReply: { key: 'r', text: 'Three receipts\n\nfrom the garden centre.' },
    news: [],
    failure: null,
    tools: [],
    crab: 'rest' as const,
  }

  test('says, in the hall of a phone, the start of the newest reply on one line', () => {
    expect(rowLine(state, 'idle', true)).toBe('Three receipts from the garden centre.')
    expect(rowLine(state, 'idle', false)).toBe('')
  })

  test('says first what the Wicamarade does, or that it waits or is stopped', () => {
    expect(rowLine({ ...state, doing: 'Searching your notes…' }, 'working', true)).toBe(
      'Searching your notes…',
    )
    expect(rowLine(state, 'waiting', true)).toBe('Waits for you')
    expect(rowLine(state, 'stopped', true)).toBe('On a break')
    // A request made in a channel is answered there, so the row says where.
    expect(rowLine(state, 'waiting', true, 'Kitchen garden')).toBe('Asks you in Kitchen garden')
    expect(rowLine({ ...state, doing: 'Sorting…' }, 'working', true, 'Kitchen garden')).toBe(
      'Sorting…',
    )
  })

  test("takes a tool dropped on it, for the row's Wicamarade, and carries its ink", () => {
    const out = renderToStaticMarkup(
      <WicaProvider client={unanswered}>
        <WicamaradeRow
          agent={{ id: 'agt_3c6ef362', name: 'Rosa', stopped: false }}
          current={false}
          depth={0}
        />
      </WicaProvider>,
    )
    expect(out).toContain('data-gift-to="agt_3c6ef362"')
    expect(out).toContain('data-gift-name="Rosa"')
    expect(out).toMatch(/wica-row-(red|ochre)/u)
  })
})
