// What makes a story of the hall and what does not, from journals as Wica writes them: which
// answers are news, in which order the stories come, and where the person's words go (the
// wica-interface skill, "What waits is a pile of stories").

import { describe, expect, test } from 'bun:test'
import type {
  AgentRow,
  ChannelRow,
  Item,
  SheetStep,
  WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { showLanguage } from '../src/language/i18n.ts'
import { answeredWords, conversationView, type Request } from '../src/conversation/view.ts'
import { newsOf, placeOfCount, saidIn, seenAtFirst, seenWithoutGap } from '../src/rooms/news.ts'
import {
  addressed,
  crowdOf,
  draftFor,
  keyOf,
  pileWords,
  roomOf,
  agentOf,
  storiesOf,
  type Story,
  type Waits,
  storyFrom,
  waitingOf,
  withHeld,
  withPeople,
  withSteps,
} from '../src/rooms/waiting.ts'
import { answerStep } from '../src/rooms/steps.ts'
import { roomStateOf, unreadIn } from '../src/rooms/watch.tsx'
import { isFormOver, leftFor } from '../src/rooms/words-left.ts'

const at = '2026-12-05T10:00:00.000Z'
let n = 0
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const parts = (text: string) => [{ type: 'text', text }]
/** What the person wrote, as Wica records it. */
const said = (text: string, more: object = {}) =>
  item({ kind: 'message', parts: parts(text), meta: { wake: { kind: 'person', ...more } } })
/** What something else than the person woke it with. */
const woken = (wake: object, text = 'It is time.') =>
  item({ kind: 'context', role: 'user', trust: 'known', parts: parts(text), meta: { wake } })
const clock = () => woken({ kind: 'timer', timerId: 't', setBy: 'agent', due: at, missed: 0 })
const reply = (text: string) => item({ kind: 'text', text })
const call = (callId: string, tool: string, input: object = {}) =>
  item({ kind: 'tool_call', callId, tool, input, mode: 'awaited' })
const back = (callId: string, text = 'Done.', more: object = {}) =>
  item({ kind: 'tool_result', callId, output: parts(text), ...more })
const asks = (callId: string) =>
  call(callId, 'ask_user', {
    kind: 'choice',
    question: 'Which day?',
    options: [{ label: 'Monday' }],
  })
const answer = (callId: string) =>
  back(callId, 'Monday', { meta: { wake: { kind: 'person', actionId: 'a' } } })
const notify = (callId: string) =>
  call(callId, 'notify', { title: 'Frost', text: 'Bring the tree in.', urgency: 'normal' })

const seenUpTo = (upTo: number, alone: readonly number[] = []) => ({ journal: 'a', upTo, alone })
/** `seen`: how many items of the journal were seen, `null` when nothing counted it. */
const news = (items: readonly Item[], seen: number | null = 0) =>
  newsOf(items, conversationView(items, new Map()), seen === null ? null : seenUpTo(seen)).map(
    ({ text, places }) => ({ text, places }),
  )
const texts = (items: readonly Item[]) => news(items).map(({ text }) => text)

describe('a reply to something the person did makes no story', () => {
  const done: Record<string, readonly Item[]> = {
    'a message, wherever they wrote it': [said('Plan it'), reply('Planned.')],
    'a message in a channel': [said('Plan it', { said: 'm1' }), reply('Planned.')],
    'a message from their editor': [said('Plan it', { editor: true }), reply('Planned.')],
    'a message from before Wica recorded what woke it': [
      item({ kind: 'message', parts: parts('Plan it') }),
      reply('Planned.'),
    ],
    'an answer to a question': [said('Plan it'), asks('q'), answer('q'), reply('Noted.')],
    'an answer to a question it asked by itself': [
      clock(),
      asks('q'),
      answer('q'),
      reply('Noted.'),
    ],
    'an act in a page it showed': [
      said('Show me'),
      reply('Here.'),
      woken({ kind: 'page', callId: 'p' }, 'Ticked: bread'),
      reply('Bread it is.'),
    ],
    'making it': [woken({ kind: 'birth' }, 'You keep the garden.'), reply('I keep it.')],
    'a long work with several tools': [
      said('Sort them'),
      call('a', 'search'),
      back('a'),
      reply('Still at it.'),
      call('b', 'search'),
      back('b'),
      reply('All sorted.'),
    ],
    'a message a timer came just after': [said('Plan it'), clock(), reply('Planned.')],
    'the end of a compaction it asked for meanwhile': [
      said('Tidy up'),
      call('c', 'compact_conversation'),
      back('c'),
      reply('I do.'),
      woken({ kind: 'wica' }, 'Compacted.'),
      reply('Tidied.'),
    ],
    'what another Wicamarade says in the channel': [
      said('Talk', { said: 'm1' }),
      reply('Hello.'),
      woken({ kind: 'agent', agentId: 'b', said: 'm2' }, 'Hello to you.'),
      reply('Nice day.'),
    ],
  }
  for (const [what, items] of Object.entries(done))
    test(what, () => expect(texts(items)).toEqual([]))
})

const limit = () => woken({ kind: 'limit', limit: 3, until: at })
/** A call whose leave the person gave or refused. */
const decided = (how: string, more: object = {}) => [
  call('w', 'write'),
  item({ kind: 'permission', callId: 'w', answer: 'pending' }),
  item({
    kind: 'permission',
    callId: 'w',
    answer: how,
    meta: { wake: { kind: 'person', ...more } },
  }),
]

test('a story that is over says the answer the conversation kept', () => {
  expect(answeredWords([asks('q'), answer('q')], 'q')).toBe('Answered: Monday')
  expect(answeredWords(decided('allow'), 'w')).toBe('You allowed it.')
  expect(answeredWords(decided('deny'), 'w')).toBe('You refused it.')
  expect(answeredWords(decided('deny', { sentence: true }), 'w')).toBe(
    'You wrote instead of answering.',
  )
})

describe('what it chooses to say makes one', () => {
  const sources: Record<string, object> = {
    'a timer': { kind: 'timer', timerId: 't', setBy: 'agent', due: at, missed: 0 },
    'a request to its address': { kind: 'webhook' },
    'the news of a service': { kind: 'mcp', server: 'mail' },
    'the end of work it had left running': { kind: 'background', callId: 'w' },
    'another Wicamarade': { kind: 'agent', agentId: 'b' },
    'a program of the person': { kind: 'program', name: 'Script' },
  }
  for (const [what, wake] of Object.entries(sources))
    test(`when ${what} woke it`, () => {
      const before = [said('Watch the frost'), reply('I will.')]
      expect(texts([...before, woken(wake), reply('It freezes tonight.')])).toEqual([
        'It freezes tonight.',
      ])
    })

  test('when its limit of wake-ups is reached, beside what it does and waits for', () => {
    const before = [said('Plan it'), asks('q')]
    const [told, ...others] = texts([...before, limit(), answer('q'), reply('Noted.')])
    expect(told).toContain('limit of 3 wake-ups a day')
    expect(others).toEqual([])
    const view = conversationView([...before, limit()], new Map())
    expect(view.waiting).toBe(true)
    expect(view.entries.at(-1)).toMatchObject({ type: 'wake', text: told })
  })

  test('when its limit of wake-ups is reached, in the language of the person', () => {
    showLanguage('fr')
    try {
      const reached = { ...limit(), defer: true } as Item
      expect(texts([said('Plan it'), reply('Yes.'), reached])).toEqual([
        expect.stringContaining('Sa limite de 3 réveils par jour est atteinte.'),
      ])
    } finally {
      showLanguage('en')
    }
  })

  test('when nobody answered its question in time', () => {
    const late = back('q', 'No answer.', { meta: { wake: { kind: 'deadline' } } })
    expect(texts([said('Plan it'), asks('q'), late, reply('Monday, then.')])).toEqual([
      'Monday, then.',
    ])
  })

  test('when something wakes it while its question to the person still waits', () => {
    expect(texts([said('Plan it'), asks('q'), clock(), reply('It freezes tonight.')])).toEqual([
      'It freezes tonight.',
    ])
  })

  test('with everything it said in that turn, before its tools and its question too', () => {
    const items = [clock(), reply('There is a gas leak.'), call('a', 'write_note'), back('a')]
    expect(texts([...items, reply('Noted.')])).toEqual(['There is a gas leak.\n\nNoted.'])
    expect(texts([clock(), reply('The plumber wrote.'), asks('q')])).toEqual(['The plumber wrote.'])
  })

  test('when the person starts it again after a failure, as what had woken it did', () => {
    const failed = item({ kind: 'model_failed', error: 'Refused.' })
    const again = item({ kind: 'resumed', meta: { wake: { kind: 'person' } } })
    expect(texts([clock(), failed, again, reply('It freezes.')])).toEqual(['It freezes.'])
    expect(texts([said('Plan it'), failed, again, reply('Planned.')])).toEqual([])
  })

  test('once for each time it was woken, until the person saw it', () => {
    const items = [
      clock(),
      reply('First.'),
      said('Thanks'),
      reply('Welcome.'),
      clock(),
      reply('Then.'),
    ]
    expect(news(items)).toEqual([
      { text: 'First.', places: [2] },
      { text: 'Then.', places: [6] },
    ])
    expect(news(items, 2)).toEqual([{ text: 'Then.', places: [6] }])
    expect(news(items, 6)).toEqual([])
    // Said before any device counted the room, it was not seen either.
    expect(news(items, null)).toEqual(news(items))
  })
})

describe('a notification makes a story', () => {
  const told = '**Frost**\n\nBring the tree in.'

  test('even in a turn the person started, and its reply there makes none', () => {
    const items = [said('Watch it'), notify('n'), back('n', 'Sent.'), reply('I told you.')]
    expect(news(items)).toEqual([{ text: told, places: [2] }])
    expect(news(items, 2)).toEqual([])
  })

  test('and only one with what it says by itself', () => {
    const items = [clock(), notify('n'), back('n', 'Sent.'), reply('It freezes tonight.')]
    expect(news(items)).toEqual([{ text: `${told}\n\nIt freezes tonight.`, places: [2, 4] }])
  })

  test('not when the call was refused', () => {
    const refused = [
      said('Watch it'),
      notify('n'),
      item({ kind: 'permission', callId: 'n', answer: 'deny', decidedBy: 'rules' }),
      back('n', 'Refused.', { isError: true }),
      reply('I could not.'),
    ]
    expect(texts(refused)).toEqual([])
  })
})

test('a question makes a story in every case, whoever started the turn', () => {
  for (const first of [said('Plan it'), clock()]) {
    const items = [first, asks('q2')]
    const view = conversationView(items, new Map())
    const [story] = waitingOf([agent('a')], new Map([['a', roomStateOf(view, false)]]))
    expect(story).toMatchObject({ kind: 'request', request: { callId: 'q2' } })
  }
})

const agent = (id: string) => ({ id, name: id.toUpperCase() }) as AgentRow
const channel = (id: string, held = false) =>
  ({ id, title: id, held, members: [] }) as unknown as ChannelRow
const ask = (who: string, key: string, seat?: string): Story => ({
  kind: 'request',
  agent: agent(who),
  request: { type: 'question', key, callId: key } as Request,
  ...(seat === undefined
    ? {}
    : { seat: { conversationId: `${seat}:${who}`, channel: channel(seat) } }),
})
const told = (who: string): Waits => ({
  kind: 'result',
  agent: agent(who),
  journal: who,
  news: [{ key: 'k', text: 'Done.', places: [2] }],
})
const program = {
  kind: 'program',
  request: { caller: 'program:x', callId: 'p1', program: 'Agenda' },
} as Story

/** What a check of the Wicamarade `A` asks, set in that conversation. */
const asked = (conversation: string) =>
  ({
    caller: `check:${conversation}:k`,
    callId: 'c1',
    check: { conversation, agent: 'A', note: 'the price' },
  }) as Extract<Story, { kind: 'program' }>['request']

describe('the stories', () => {
  test('put what a program asks and a held channel after the requests, and the news last', () => {
    const waiting = withHeld([ask('a', '1'), told('b')] as Parameters<typeof withHeld>[0], [
      channel('kitchen', true),
      channel('attic'),
    ])
    const stories = storiesOf(waiting, [(program as Extract<Story, { kind: 'program' }>).request])
    expect(stories.map((story) => story.kind)).toEqual(['request', 'held', 'program', 'result'])
    expect(new Set(stories.map(keyOf)).size).toBe(4)
    expect(pileWords(stories)).toEqual({ title: '4 stories for you', asks: '3 need your answer' })
    expect(pileWords([told('b')])).toEqual({ title: '1 story for you', asks: null })
  })

  test("show what a Wicamarade's check asks as that Wicamarade's, its seat in a channel too", () => {
    const stories = storiesOf([], [asked('a'), asked('kitchen:a')], [agent('b'), agent('a')])
    expect(stories.map((story) => agentOf(story)?.id)).toEqual(['a', 'a'])
    expect(crowdOf(stories).map((crab) => crab.agent.id)).toEqual(['a'])
  })

  test('bring each Wicamarade once around the pile, with its first story', () => {
    const stories = [ask('a', '1'), ask('b', '2'), ask('a', '3'), program, told('a'), told('c')]
    expect(crowdOf(stories).map((crab) => [crab.agent.id, keyOf(crab.story)])).toEqual([
      ['a', 'request:a:1'],
      ['b', 'request:b:2'],
      ['c', 'result:c'],
    ])
  })

  test('go over what was answered meanwhile, and keep the news that was read', () => {
    const stories = [ask('a', '1'), ask('b', '2'), told('c')]
    const waits = new Set([keyOf(stories[0]!)])
    expect(storyFrom(stories, 0, 1, waits)).toBe(2)
    expect(storyFrom(stories, 2, 1, waits)).toBeNull()
    expect(storyFrom(stories, 2, -1, waits)).toBe(0)
    expect(storyFrom(stories, 2, -1, new Set())).toBeNull()
  })

  test('name the one the person answers when several ask in the same channel (ADR 0096)', () => {
    const stories = [ask('a', '1', 'kitchen'), ask('b', '2', 'kitchen'), ask('c', '3')]
    expect(addressed('Yes', stories[0]!, stories)).toBe('@A Yes')
    expect(addressed('Yes', stories[0]!, [stories[0]!, stories[2]!])).toBe('Yes')
    expect(addressed('Yes', stories[2]!, stories)).toBe('Yes')
  })
})

describe('what counts as seen', () => {
  const items = [said('One'), reply('First.'), said('Two'), reply('Second.'), notify('n')]
  const all = [...items, back('n', 'Sent.')]
  const what = saidIn(all)

  test('goes as far as nothing said before was missed', () => {
    expect(what).toEqual({ replies: [2, 4], chosen: [5], all: [2, 4, 5] })
    expect(seenWithoutGap(what.all, seenUpTo(0))).toBeNull()
    // The last one was read in a story, the ones before were not.
    expect(seenWithoutGap(what.all, seenUpTo(0, [5]))).toBeNull()
    expect(seenWithoutGap(what.all, seenUpTo(0, [2, 5]))).toBe(2)
    expect(seenWithoutGap(what.all, seenUpTo(2, [4, 5]))).toBe(5)
    expect(seenWithoutGap(what.all, seenUpTo(5))).toBeNull()
  })

  test('starts, in a room nothing counted, with its replies and never with what it chose to say', () => {
    const journal = [
      said('One'),
      reply('First.'),
      clock(),
      reply('It freezes.'),
      said('Two'),
      reply('Second.'),
    ]
    const first = seenAtFirst(saidIn(journal))
    expect(first).toEqual({ upTo: 2, alone: [6] })
    expect(
      newsOf(journal, conversationView(journal, new Map()), { journal: 'a', ...first }),
    ).toMatchObject([{ text: 'It freezes.' }])
  })

  test('begins with what an earlier Wica counted in this browser', () => {
    // Who had read every reply had read what came with them.
    expect([0, 1, 2, 9].map((count) => placeOfCount(what, count))).toEqual([0, 2, 5, 5])
  })
})

test('what a Wicamarade says by itself in a channel is a story of its own, that leads there', () => {
  const items = [clock(), reply('It freezes.')]
  const view = conversationView(items, new Map())
  const state = (journal: string) => ({
    ...roomStateOf(view, false, 0, newsOf(items, view, seenUpTo(0))),
    journal,
  })
  const stories = waitingOf(
    [agent('a')],
    new Map([
      ['a', state('a')],
      ['c:a', { ...state('c:a'), seat: { channel: 'c', agent: 'a' } }],
    ]),
    [channel('c')],
  )
  expect(stories.map(keyOf)).toEqual(['result:a', 'result:c:a'])
  expect(stories.map((story) => roomOf(story))).toEqual([
    { page: 'agent', agentId: 'a' },
    { page: 'conversation', conversationId: 'c' },
  ])
})

const others = () => woken({ kind: 'agent', agentId: 'b', said: 'm2' }, 'Nod.')

describe('a channel', () => {
  test('counts the replies of all its Wicamarades that were not read, and of no other', () => {
    const view = conversationView([], new Map())
    const seat = (where: string, who: string, unread: number) =>
      [
        `${where}:${who}`,
        { ...roomStateOf(view, false, unread), seat: { channel: where, agent: who } },
      ] as const
    const states = new Map([
      seat('c', 'a', 1),
      seat('c', 'b', 2),
      seat('d', 'a', 4),
      ['a', roomStateOf(view, false, 8)] as const,
    ])
    expect(unreadIn(states, 'c')).toBe(3)
  })

  test('does not count what a Wicamarade wrote and chose not to send', () => {
    const quiet = [others(), reply('Nothing to add.'), call('s', 'stay_silent'), back('s')]
    const items = [...quiet, others(), reply('I agree.')]
    expect(saidIn(items).replies).toEqual([6])
  })
})

describe('what the person began in a story', () => {
  const view = conversationView([], new Map())
  const quiet = roomStateOf(view, false)
  const place = draftFor(told('a'))
  const waits = roomStateOf(view, false, 0, [{ key: 'k', text: 'Done.', places: [2] }])
  const rooms = (state?: typeof quiet) => ({
    agents: [agent('a')],
    states: new Map(state === undefined ? [] : [['a', state] as const]),
    channels: [],
  })

  test('goes to its room once the story is gone, and not before that is known', () => {
    expect(leftFor(rooms(), { place, room: 'a' })).toBeNull()
    expect(leftFor(rooms(waits), { place, room: 'a' })).toBeNull()
    expect(leftFor(rooms(quiet), { place, room: 'a' })).toBe('A')
  })

  test('is forgotten with its request when it is a form', () => {
    const request = { type: 'question', key: 'q', callId: 'q' } as Request
    const programs = { waiting: [], known: false, reload: () => {} }
    const asking = new Map([['a', { ...quiet, requests: [request] }]])
    expect(isFormOver({ states: asking, programs }, 'agent:a q')).toBe(false)
    expect(isFormOver({ states: new Map(), programs }, 'agent:a q')).toBe(false)
    expect(isFormOver({ states: new Map([['a', quiet]]), programs }, 'agent:a q')).toBe(true)
    expect(isFormOver({ states: asking, programs }, 'program:x p')).toBe(false)
    expect(
      isFormOver({ states: asking, programs: { ...programs, known: true } }, 'program:x p'),
    ).toBe(true)
    expect(
      isFormOver({ states: asking, programs: { ...programs, known: true } }, 'check:a:k c'),
    ).toBe(true)
  })
})

test('of the guests who ask for an account, one makes a story, which needs an answer', () => {
  const requests = ['zoe@example.com', 'bob@example.com'].map((email) => ({ email, askedAt: at }))
  const stories = withPeople([], [], [], [], requests)
  expect(stories.map(keyOf)).toEqual(['account:zoe@example.com'])
  expect(pileWords(stories)).toEqual({ title: '1 story for you', asks: '1 needs your answer' })
})

/** A step that waits for the person, written by `by`. */
const step = (by: SheetStep['by']): SheetStep => ({
  id: 's',
  name: 'Send Bob the keys',
  description: '',
  state: 'waits_for_person',
  things: [],
  by,
  doneAt: null,
})

describe('a step of the sheet that waits', () => {
  const crab = { id: 'a', kind: 'agent', name: 'Vie perso' } as AgentRow
  const story = (by: SheetStep['by']) => {
    const sheet = { title: 'The move', steps: [step(by)] }
    const [found] = withSteps([], [{ conversationId: 'a', sheet }], [crab], [], 'ada')
    if (found?.kind !== 'step') throw new Error('no story')
    return found
  }
  const bob = { kind: 'person', id: 'bob', name: 'Bob' } as const

  test('is from who wrote it, and no crab carries what someone else wrote', () => {
    expect(story({ kind: 'agent', id: 'a' }).writer).toBeNull()
    expect(story({ kind: 'person', id: 'ada', name: 'Ada' }).writer).toBeNull()
    expect(story(bob).writer).toEqual(bob)
    expect(crowdOf([story(bob)])).toEqual([])
    expect(crowdOf([story({ kind: 'agent', id: 'a' })])).toHaveLength(1)
  })

  test('is answered without the words of someone else in the mouth of the person', async () => {
    const sent: { parts: readonly { text?: string }[]; step?: string }[] = []
    const client = {
      changeStep: async () => ({
        ok: true,
        value: { sheet: { title: 'The move', steps: [step(bob)] } },
      }),
      send: async (_: string, body: (typeof sent)[number]) => {
        sent.push(body)
        return { ok: true, value: undefined }
      },
    } as unknown as WicaClient
    await answerStep(client, 'a', step(bob), null, story(bob).writer)
    await answerStep(client, 'a', step(bob), 'Not yet.', story(bob).writer)
    expect(sent.map(({ parts: [part], step: of }) => [part!.text, of])).toEqual([
      ['Step 1 of the sheet, written by Bob, is done.', 's'],
      ['About step 1 of the sheet, written by Bob: Not yet.', 's'],
    ])
  })
})
