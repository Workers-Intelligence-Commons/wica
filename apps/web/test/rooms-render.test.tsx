// The pieces of the rooms as the web build draws them: React Native for Web stands in for React
// Native, as Expo's web export does.

import { describe, expect, test } from 'bun:test'
import type { AgentRow, ModelsView, WicaClient } from '@workers-intelligence-commons/wica-client'
import { ICONS } from '@workers-intelligence-commons/icons'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { IconButton, IconLink } = await import('../src/ui/IconButton.tsx')
const { PresenceDot } = await import('../src/rooms/Avatar.tsx')
const { Room, openingView } = await import('../src/rooms/Room.tsx')
const { backRoomViews } = await import('../src/rooms/BackRoom.tsx')
const { Toast } = await import('../src/notices.tsx')
const { buttonWords } = await import('../src/composer/choice.ts')
const { doorsOf, doorWords, offersTools } = await import('../src/rooms/Hall.tsx')
const { alsoWaiting, asksWords, roomOf, waitingOf, withHeld } =
  await import('../src/rooms/waiting.ts')
const { EntryView } = await import('../src/conversation/Conversation.tsx')
const { HouseCrab } = await import('../src/rooms/HouseCrab.tsx')
const { withRooms } = await import('../src/screens/Shell.tsx')
const { Text } = await import('react-native')
const { NewAgent } = await import('../src/screens/NewAgent.tsx')
const { Editor } = await import('../src/settings/Notifications.tsx')
const { trashedKind, trashedLine } = await import('../src/screens/Trash.tsx')
const { Menu, MenuRow, MenuRows, MenuRule } = await import('../src/ui/Menu.tsx')
const { Aside, Empty, Help } = await import('../src/ui/kit.tsx')
const { Rename } = await import('../src/ui/Rename.tsx')
const { WicaProvider } = await import('@workers-intelligence-commons/wica-react')

/** Nothing reads the client while the page is drawn on the server, so an empty one does. */
const html = (page: ReactNode) =>
  renderToStaticMarkup(<WicaProvider client={{} as WicaClient}>{page}</WicaProvider>)

describe('an icon alone', () => {
  test('says its words to screen readers and in a tooltip, and draws an icon of wic-icons', () => {
    const out = html(
      <IconButton icon="brain" label="Show the reasoning" count={3} onPress={() => {}} />,
    )
    expect(out).toContain('aria-label="Show the reasoning"')
    expect(out).toMatch(/class="[^"]*wic-tip[^"]*"[^>]*>Show the reasoning</u)
    expect(out).toContain(`<path d="${ICONS.brain}">`)
    expect(out).toContain('>3<')
  })

  test('says whether what it opens is open, and leads to its page as a link', () => {
    expect(html(<IconButton icon="info" label="Details" expanded onPress={() => {}} />)).toContain(
      'aria-expanded="true"',
    )
    const link = html(<IconLink icon="house" label="Home" to={{ page: 'home' }} current />)
    expect(link).toContain('href="/"')
    expect(link).toContain('aria-current="page"')
  })
})

describe('a model failure in the conversation', () => {
  test("is signed by the Wicamarade and says in plain words what happened, not the provider's JSON", () => {
    const raw = '429 {"type":"error","error":{"type":"rate_limit_error","message":"Too fast"}}'
    const out = html(
      <EntryView
        entry={{ type: 'failure', key: 'f1', text: raw }}
        conversationId="c1"
        replier="Garden"
        entering={false}
        actions={null}
      />,
    )
    expect(out).toContain('>Garden<')
    expect(out).not.toContain('>assistant<')
    expect(out).toContain('The provider asks to slow down')
    expect(out).not.toContain('rate_limit_error')
  })
})

describe('the presence dot', () => {
  test('shows nothing for an idle Wicamarade, and a named shape for each other state', () => {
    expect(html(<PresenceDot presence="idle" />)).toBe('')
    for (const [presence, word] of [
      ['working', 'Working'],
      ['waiting', 'Waits for you'],
      ['stopped', 'On a break'],
    ] as const) {
      const out = html(<PresenceDot presence={presence} />)
      expect(out).toContain(`aria-label="${word}"`)
      expect(out).toContain(`wica-dot-${presence}`)
    }
  })
})

describe('a room', () => {
  const views = [
    {
      id: 'told',
      icon: 'bell',
      label: 'What Wica told you here',
      word: 'Notices',
      render: () => 'notices',
    },
    {
      id: 'transcript',
      icon: 'markdown-logo',
      label: 'As Markdown',
      word: 'Transcript',
      render: () => 'text',
    },
  ] as const

  test('opens with its dock closed, its tabs on the edge, and its name on the wall', () => {
    const out = html(
      <Room title="Papers" crab="agt_3c6ef362" views={views}>
        <Text>conversation</Text>
      </Room>,
    )
    expect(out).toMatch(/<h1[^>]*role="heading"/u)
    expect(out).toContain('>Papers<')
    expect(out).toContain('href="/"')
    expect(out).toContain('role="tablist"')
    expect(out.match(/role="tab"/gu)).toHaveLength(2)
    expect(out).not.toContain('aria-selected="true"')
    expect(out).not.toContain('role="tabpanel"')
    expect(out).not.toContain('notices')
  })

  test("has no view of the Wicamarade's instructions, which Wica writes itself", () => {
    const ids = backRoomViews({
      conversationId: 'c1',
      agentId: 'c1',
      title: 'Papers',
      replier: 'Papers',
      place: '/c/c1',
    }).map((view) => view.id)
    expect(ids).toEqual(['shelf', 'told', 'notes', 'machines', 'transcript'])
  })

  test('names its tabs for what they hold: the notes the Wicamarade keeps, and the transcript', () => {
    const named = backRoomViews({
      conversationId: 'c1',
      agentId: 'c1',
      title: 'Papers',
      replier: 'Basil',
      place: '/c/c1',
    }).map((view) => [view.word, view.label])
    expect(named).toEqual([
      ['Shelf', 'The shelf'],
      ['Notices', 'What Wica told you here'],
      ['Notes', 'What Basil keeps in its notes'],
      ['Machines', 'Machines'],
      ['Transcript', 'The whole conversation, to copy or download'],
    ])
  })

  test('opens its dock on the view used last, or on the first one', () => {
    expect(openingView(views, 'transcript')).toBe('transcript')
    expect(openingView(views, 'machines')).toBe('told')
    expect(openingView(views, null)).toBe('told')
    expect(openingView([], null)).toBeNull()
  })
})

describe('a toast', () => {
  test('is one sentence, an icon, the count of the others, its action and a close button', () => {
    const out = html(
      <Toast
        notice={{
          id: 1,
          place: '/',
          at: '2026-12-09T10:00:00.000Z',
          text: '“Papers” is in the trash.',
          warn: true,
          action: { label: 'Undo', run: () => {} },
        }}
        more={2}
        onClose={() => {}}
      />,
    )
    // A warning is said at once to screen readers.
    expect(out).toContain('role="alert"')
    expect(out).toContain('wica-toast-warn')
    expect(out).toContain('“Papers” is in the trash.')
    expect(out).toContain('aria-label="2 more"')
    expect(out).toContain('>Undo<')
    expect(out).toContain('aria-label="Close"')
    expect(out).toContain(`<path d="${ICONS.warning}">`)
  })
})

describe('the model button of the composer', () => {
  const models: ModelsView = {
    default: 'test/replies',
    defaultReasoning: null,
    defaultLevel: 'test',
    models: [
      {
        id: 'test/replies',
        name: 'Replies',
        provider: { id: 'test', name: 'Test', logo: null },
        reasoningLevels: ['low', 'high'],
        contextSize: 1000,
        access: null,
      },
      {
        id: 'test/plain',
        name: 'Plain',
        provider: { id: 'test', name: 'Test', logo: null },
        reasoningLevels: [],
        contextSize: 1000,
        access: null,
      },
    ],
  }

  test('names the provider, the model and the thinking level the next message goes with, without hovering', () => {
    expect(buttonWords(null, { model: null, reasoning: null })).toEqual({
      provider: null,
      text: 'Loading the models',
      label: 'Loading the models',
    })
    const testProvider = { id: 'test', name: 'Test', logo: null }
    expect(buttonWords(models, { model: null, reasoning: null })).toEqual({
      provider: testProvider,
      text: 'Replies · Default',
      label: 'Replies · Default, through Test. Change the model.',
    })
    expect(buttonWords(models, { model: 'test/replies', reasoning: 'high' }).text).toBe(
      'Replies · High',
    )
    // A model that does not reason has no level to say.
    expect(buttonWords(models, { model: 'test/plain', reasoning: null }).text).toBe('Plain')
    // The level the levels above choose goes with the model they choose (ADR 0065).
    const leveled = { ...models, defaultReasoning: 'low' as const }
    expect(buttonWords(leveled, { model: null, reasoning: null }).text).toBe('Replies · Low')
    expect(buttonWords(leveled, { model: 'test/replies', reasoning: null }).text).toBe(
      'Replies · Default',
    )
  })

  test("shows a model's short name, and the logo of the provider whose credit it uses", () => {
    const openRouter = { id: 'openrouter', name: 'OpenRouter', logo: 'openrouter' }
    const qwen: ModelsView = {
      ...models,
      models: [
        {
          id: 'openrouter/qwen/qwen4-35b-a3b',
          name: 'Qwen: Qwen4 35B',
          provider: openRouter,
          reasoningLevels: ['low', 'medium', 'high'],
          contextSize: 1000,
          access: 'person',
        },
      ],
    }
    expect(
      buttonWords(qwen, { model: 'openrouter/qwen/qwen4-35b-a3b', reasoning: 'medium' }),
    ).toEqual({
      provider: openRouter,
      text: 'Qwen4 35B · Medium',
      label: 'Qwen4 35B · Medium, through OpenRouter. Change the model.',
    })
  })
})

const agent = (id: string): AgentRow => ({
  id,
  kind: 'agent',
  name: id,
  model: null,
  organizationId: null,
  stopped: false,
  hasWebhook: false,
  createdAt: '2026-12-01T00:00:00.000Z',
})

const state = (requests: number, unread: number) => ({
  presence: 'idle' as const,
  doing: null,
  unread,
  requests: Array.from({ length: requests }, (_, i) => ({
    type: 'question' as const,
    key: `q${i}`,
    callId: `c${i}`,
    input: { kind: 'confirm' as const, question: 'Now?' },
  })),
  lastReply: { key: 'r', text: 'Done.' },
  news: Array.from({ length: unread }, (_, i) => ({
    key: `t${i}`,
    text: 'Done.',
    places: [i + 1],
  })),
  failure: null as string | null,
  tools: [],
  crab: 'rest' as const,
})

describe('the hall', () => {
  test('shows every request first, then the rooms with replies unread', () => {
    const waiting = waitingOf(
      [agent('garden'), agent('papers'), agent('letters')],
      new Map([
        ['garden', state(0, 2)],
        ['papers', state(1, 0)],
        ['letters', state(0, 0)],
      ]),
    )
    expect(waiting.map((w) => [w.kind, w.agent.id])).toEqual([
      ['request', 'papers'],
      ['result', 'garden'],
    ])
  })

  test('lists what a Wicamarade asks in a channel, with the channel it goes into', () => {
    const channel = { id: 'kitchen', title: 'Kitchen', held: false } as never
    const waiting = waitingOf(
      [agent('garden'), agent('cook')],
      new Map<string, import('../src/rooms/watch.tsx').RoomState>([
        ['garden', state(0, 0)],
        ['cook', state(0, 0)],
        ['kitchen:cook', { ...state(1, 0), seat: { channel: 'kitchen', agent: 'cook' } }],
      ]),
      [channel],
    )
    expect(waiting.map((w) => [w.kind, w.agent.id])).toEqual([['request', 'cook']])
    expect(roomOf(waiting[0]!)).toEqual({ page: 'conversation', conversationId: 'kitchen' })
    expect(waiting[0]).toMatchObject({ seat: { conversationId: 'kitchen:cook' } })
    // The hall says where it asks, since the Wicamarade's own room holds no request.
    expect(asksWords(waiting[0] as never)).toBe('cook asks you in Kitchen')
    const own = waitingOf([agent('cook')], new Map([['cook', state(1, 0)]]))
    expect(asksWords(own[0] as never)).toBe('cook asks you')
  })

  test('lists a channel whose Wicamarades wait to go on, after the requests and before the replies', () => {
    const held = { id: 'chat', title: 'Chat', held: true, members: ['garden'] } as never
    const waiting = withHeld(
      waitingOf(
        [agent('garden'), agent('papers')],
        new Map([
          ['garden', state(0, 2)],
          ['papers', state(1, 0)],
        ]),
      ),
      [held, { id: 'calm', title: 'Calm', held: false } as never],
    )
    expect(waiting.map((w) => w.kind)).toEqual(['request', 'held', 'result'])
    expect(roomOf(waiting[1]!)).toEqual({ page: 'conversation', conversationId: 'chat' })
    expect(alsoWaiting(waiting).map((w) => w.kind)).toEqual(['request', 'held'])
  })

  test('puts first a Wicamarade stopped on a failure, which nothing moves until the person acts', () => {
    const waiting = waitingOf(
      [agent('papers'), agent('garden')],
      new Map([
        ['papers', state(1, 0)],
        ['garden', { ...state(0, 0), failure: '401 invalid x-api-key' }],
      ]),
    )
    expect(waiting.map((w) => [w.kind, w.agent.id])).toEqual([
      ['failure', 'garden'],
      ['request', 'papers'],
    ])
  })

  test('lists as also waiting the requests and failures, never a reply not read yet', () => {
    const [, ...rest] = waitingOf(
      [agent('garden'), agent('papers'), agent('letters')],
      new Map([
        ['garden', state(0, 2)],
        ['papers', state(1, 0)],
        ['letters', state(1, 1)],
      ]),
    )
    expect(alsoWaiting(rest).map((w) => [w.kind, w.agent.id])).toEqual([['request', 'letters']])
  })

  test("says on a door what its Wicamarade does in the sidebar's words", () => {
    // A door with nothing to announce says the last thing said there.
    expect(doorWords('idle', 0, 'The **receipt** is kept.')).toBe('The receipt is kept.')
    expect(doorWords('waiting', 0, 'The receipt is kept.')).toBe('Waits for you')
    expect(doorWords('idle', 2)).toBe('Answered')
    expect(doorWords('waiting', 0)).toBe('Waits for you')
  })
})

const named = (id: string) => ({ id, name: id }) as unknown as AgentRow

describe('the house crab', () => {
  test('holds its text up on its card, and says nothing itself', () => {
    const out = html(<HouseCrab>Nothing yet. Write the first message below.</HouseCrab>)
    expect(out).toContain('class="wica-crab"')
    expect(out).toMatch(
      /wica-house-card[^>]*>[\s\S]*Nothing yet\. Write the first message below\./u,
    )
    expect(out).not.toContain('role="img"')
  })
})

describe('the hall', () => {
  test('shows a Wicamarade that waits only once, above the doors', () => {
    const agents = [named('a'), named('b')]
    const focal = { kind: 'result', agent: agents[1]!, journal: 'garden', news: [] } as const
    const other = { kind: 'failure', agent: agents[0]!, failure: 'Refused.' } as const
    expect(doorsOf(agents, [focal]).map((a) => a.id)).toEqual(['a'])
    expect(doorsOf(agents, [focal, other])).toEqual([])
    expect(doorsOf(agents, []).map((a) => a.id)).toEqual(['a', 'b'])
  })

  test('has the list of rooms beside it, as every room has, but not Settings or the trash', () => {
    expect(withRooms({ page: 'home' })).toBe(true)
    expect(withRooms({ page: 'agent', agentId: 'a' })).toBe(true)
    expect(withRooms({ page: 'conversation', conversationId: null })).toBe(true)
    expect(withRooms({ page: 'trash' })).toBe(false)
    expect(withRooms({ page: 'settings', place: { group: 'you', section: 'appearance' } })).toBe(
      false,
    )
  })
})

describe('the New Wicamarade dialog', () => {
  test('asks for a name and, if the person likes, what it should know, but no instructions, because Wica writes them (ADR 0035)', () => {
    // Nothing reads the client while the page is drawn on the server, so an empty one does.
    const out = html(
      <WicaProvider client={{} as WicaClient}>
        <NewAgent open onClose={() => {}} onCreated={() => {}} />
      </WicaProvider>,
    )
    expect(out).toContain('New Wicamarade')
    expect(out).toContain('>Name<')
    expect(out).toContain('You shape it by talking to it.')
    expect(out).not.toMatch(/instructions/iu)
    // One text, which it reads once as it is born, and nothing else to write.
    expect(out.match(/<textarea/gu)).toHaveLength(1)
    expect(out).toContain('What it should know (optional)')
  })
})

describe('the notifications of a Wica that sends none', () => {
  test('says it once, with nothing to set', () => {
    const out = html(
      <WicaProvider client={{} as WicaClient}>
        <Editor current={{ targets: [], quietHours: null }} offered={[]} reload={async () => {}} />
      </WicaProvider>,
    )
    expect(out).toContain('This Wica sends no notification.')
    expect(out).not.toContain('no notification yet')
    expect(out).not.toContain('Quiet hours')
  })
})

describe('what a page says to explain itself', () => {
  test('sets a sentence in the plain reading face, and keeps the italic aside for a few words', () => {
    const sentence = html(<Empty>No computer yet. Pair one below.</Empty>)
    const help = html(<Help>Your name in Wica.</Help>)
    // The italic aside draws a font style of its own; a sentence set in the reading face does not.
    expect(sentence).not.toContain('r-fontStyle')
    expect(help).not.toContain('r-fontStyle')
    expect(html(<Aside>Resting</Aside>)).toContain('r-fontStyle')
  })
})

describe('the offer to give a tool', () => {
  test('waits until the person has a tool that works, rather than opening on nothing', () => {
    expect(offersTools([])).toBe(false)
    expect(offersTools([{ accounts: [{ status: 'sign-in' }] } as never])).toBe(false)
    expect(offersTools([{ accounts: [{ status: 'ready' }] } as never])).toBe(true)
  })
})

describe('a menu behind the three dots', () => {
  test('names its button, and keeps what it holds for the click that opens it', () => {
    const out = html(
      <Menu
        label="Actions for Papers"
        items={[{ label: 'Give Papers a tool', onPress: () => {} }]}
      />,
    )
    expect(out).toContain('aria-label="Actions for Papers"')
    expect(out).toContain(`<path d="${ICONS['dots-three']}">`)
    expect(out).toContain('aria-expanded="false"')
    expect(out).not.toContain('Give Papers a tool')
  })

  test('sets the choice that destroys last, after a rule, in red-ink', () => {
    const rows = html(
      <MenuRows>
        <Rename row label="Name" icon="Rename Papers" value="Papers" save={async () => null} />
        <MenuRow label="Stop Papers until you start it again" onPress={() => {}} />
        <MenuRule />
        <MenuRow danger label="Put “Papers” in the trash" onPress={() => {}} />
      </MenuRows>,
    )
    expect(rows.indexOf('wic-menu-rule')).toBeLessThan(rows.indexOf('wic-menu-danger'))
    expect(rows).toContain('Rename Papers')
    expect(rows).toContain('Stop Papers until you start it again')
    expect(rows).toContain('Put “Papers” in the trash')
  })
})

describe('a row of the trash', () => {
  test('names what it holds in the words of the interface', () => {
    expect(trashedKind({ agent: 'agent' })).toBe('Wicamarade')
    expect(trashedKind({ agent: 'channel' })).toBe('channel')
    expect(trashedKind({ agent: null })).toBe('quick question')
  })

  test('says what it holds and when Wica erases it in one piece', () => {
    expect(trashedLine({ agent: 'agent', deletedAt: '2026-12-09T12:00:00.000Z' }, false)).toBe(
      'Wicamarade · erased on 8 January 2027',
    )
    expect(trashedLine({ agent: null, deletedAt: null }, true)).toBe(
      'quick question, given to the commons',
    )
  })
})

describe('a permission', () => {
  test('shows what the call would send without the tool’s field name, cut after a few lines', async () => {
    const { sentShown } = await import('../src/conversation/Question.tsx')
    expect(sentShown([{ name: 'Text', value: 'Buy seeds' }], false)).toEqual({
      lines: [{ name: null, value: 'Buy seeds', level: 0 }],
      cut: false,
    })
    const long = sentShown([{ name: 'Text', value: 'a'.repeat(400) }], false)
    expect(long.cut).toBe(true)
    expect(long.lines[0]?.value.length).toBeLessThan(200)
    expect(
      sentShown([{ name: 'Text', value: 'a'.repeat(400) }], true).lines[0]?.value,
    ).toHaveLength(400)
    const two = sentShown(
      [
        { name: 'Title', value: 'Seeds' },
        { name: 'Body', value: 'Tomatoes' },
      ],
      false,
    )
    expect(two.lines.map((l) => l.name)).toEqual(['Title', 'Body'])
  })

  test('a long field never hides another, such as who would own what the call makes', async () => {
    const { sentShown } = await import('../src/conversation/Question.tsx')
    const { plainSent } = await import('../src/conversation/plain.ts')
    const input = {
      name: 'tidy',
      body: 'a'.repeat(5000),
      owner: { kind: 'organization', id: 'org_1' },
      visibility: { level: 'instance' },
      given: { on: ['x'], off: [], nothing: null },
    }
    const { lines, cut } = sentShown(plainSent(input, { org_1: 'Acme' }).lines, false)
    expect(cut).toBe(true)
    expect(lines.filter(({ name }) => name !== 'Body')).toEqual([
      { name: 'Name', value: 'tidy', level: 0 },
      { name: 'Belongs to', value: 'Acme, the organization', level: 0 },
      { name: 'Who can use it', value: 'everyone on this Wica', level: 0 },
      { name: 'Given', value: '', level: 0 },
      { name: 'On', value: 'x', level: 1 },
      { name: 'Off', value: 'nothing', level: 1 },
      { name: 'Nothing', value: 'nothing', level: 1 },
    ])
  })
})
